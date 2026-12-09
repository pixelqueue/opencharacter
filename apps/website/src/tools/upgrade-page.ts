import type { CharacterFile } from '@opencharacter/engine';
import example from './example-character.json' with { type: 'json' };
import { createPackLoader, type FetchEvent, type PackLoader } from './packs.ts';
import {
  type Messages,
  readCharacter,
  runUpgrade,
  specOnlyText,
  specTooNew,
  type TargetChoice,
  targetChoices,
  type WordedReport,
} from './upgrade.ts';

// The "Upgrade a character" page (src/pages/tools/upgrade.astro): wires its form to upgrade.ts.

interface State {
  character?: CharacterFile;
  choices: TargetChoice[];
  upgraded?: CharacterFile;
  busy: boolean;
}

function el<T extends HTMLElement>(root: HTMLElement, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
}

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

const list = (items: string[]) => {
  const ul = make('ul');
  for (const item of items) ul.append(make('li', item));
  return ul;
};

/** A request in the progress list: what is fetched, `pack@version`. */
const label = (e: FetchEvent) =>
  e.kind === 'versions'
    ? `${e.pack}: published versions`
    : `${e.pack}@${e.version}${e.kind === 'text' ? ': text' : ''}`;

export function start(): void {
  const root = document.getElementById('ocf-upgrade');
  const specSource = document.getElementById('ocf-spec-text')?.textContent;
  if (!root || !specSource) return;
  const specText = JSON.parse(specSource) as Messages;
  const words = specOnlyText(specText);

  const input = el<HTMLInputElement>(root, '#ocf-upgrade-input');
  const paste = el<HTMLTextAreaElement>(root, '#ocf-upgrade-paste');
  const drop = el<HTMLElement>(root, '[data-drop]');
  const message = el<HTMLElement>(root, '[data-message]');
  const pins = el<HTMLElement>(root, '[data-pins]');
  const pinsHeading = el<HTMLElement>(root, '#ocf-upgrade-pins');
  const specLine = el<HTMLElement>(root, '[data-spec]');
  const rows = el<HTMLElement>(root, '[data-pin-rows]');
  const run = el<HTMLButtonElement>(root, '[data-run]');
  const progress = el<HTMLElement>(root, '[data-progress]');
  const report = el<HTMLElement>(root, '[data-report]');
  const reportHeading = el<HTMLElement>(root, '#ocf-upgrade-report');
  const reportBody = el<HTMLElement>(root, '[data-report-body]');
  const output = el<HTMLElement>(root, '[data-output]');
  const copied = el<HTMLElement>(root, '[data-copied]');

  const state: State = { choices: [], busy: false };

  // One progress line per request, updated as it ends.
  const lines = new Map<string, HTMLLIElement>();
  const onFetch = (e: FetchEvent) => {
    const key = `${e.kind}:${e.pack}@${e.version ?? ''}`;
    let line = lines.get(key);
    if (!line) {
      line = make('li');
      lines.set(key, line);
      progress.append(line);
    }
    const status = { start: 'fetching…', done: 'done', error: 'failed' }[e.state];
    line.textContent = `${label(e)}: ${status}`;
    line.dataset.state = e.state;
  };
  const loader: PackLoader = createPackLoader({ onFetch });

  function showMessage(texts: string[], heading = 'Something went wrong'): void {
    message.replaceChildren(make('p', heading, 'ocf-message-title'));
    if (texts.length === 1) message.append(make('p', texts[0]));
    else message.append(list(texts));
    message.hidden = false;
  }
  const clearMessage = () => {
    message.hidden = true;
    message.replaceChildren();
  };

  function setBusy(busy: boolean): void {
    state.busy = busy;
    run.disabled = busy;
    run.textContent = busy ? 'Upgrading…' : 'Upgrade';
    root?.setAttribute('aria-busy', String(busy));
  }

  async function read(source: string): Promise<void> {
    if (state.busy) return;
    clearMessage();
    pins.hidden = true;
    report.hidden = true;
    progress.replaceChildren();
    lines.clear();
    const result = readCharacter(source);
    if (!result.ok) {
      showMessage([result.message], "That file can't be read");
      return;
    }
    state.character = result.character;
    const tooNew = specTooNew(result.character);
    if (tooNew) {
      showMessage([words.error(tooNew)], "This page can't upgrade that file");
      return;
    }
    setBusy(true);
    let failed = false;
    try {
      const { choices, errors } = await targetChoices(loader, result.pins);
      state.choices = choices;
      renderPins(result.character, choices);
      if (errors.length > 0) {
        showMessage(
          errors.map((e) => e.message),
          "Some of the character's packs can't be loaded",
        );
        failed = true;
      }
    } finally {
      setBusy(false);
    }
    // A pin that can't be loaded leaves nothing to upgrade.
    if (failed) run.disabled = true;
    else pinsHeading.focus();
  }

  function renderPins(character: CharacterFile, choices: TargetChoice[]): void {
    specLine.textContent = `Saved with spec ${character.specVersion}.`;
    rows.replaceChildren();
    for (const pin of character.packs) {
      const choice = choices.find((c) => c.id === pin.id);
      const row = make('tr');
      row.append(make('th', pin.id), make('td', pin.version));
      const cell = make('td');
      if (choice) {
        const select = make('select');
        select.name = pin.id;
        select.setAttribute('aria-label', `Upgrade ${pin.id} to`);
        for (const version of choice.versions) {
          const option = make(
            'option',
            version === choice.latest
              ? `${version} (latest)`
              : version === pin.version
                ? `${version} (pinned: spec only)`
                : version,
          );
          option.value = version;
          option.selected = version === choice.latest;
          select.append(option);
        }
        cell.append(select);
      } else {
        cell.textContent = 'unavailable';
      }
      row.querySelector('th')?.setAttribute('scope', 'row');
      row.append(cell);
      rows.append(row);
    }
    pins.hidden = false;
  }

  async function upgradeNow(): Promise<void> {
    if (state.busy || !state.character) return;
    clearMessage();
    report.hidden = true;
    const targets: Record<string, string> = {};
    for (const select of rows.querySelectorAll('select')) targets[select.name] = select.value;
    setBusy(true);
    try {
      const outcome = await runUpgrade({
        loader,
        character: state.character,
        targets,
        specText,
      });
      if (!outcome.ok) {
        showMessage(outcome.errors, "The character couldn't be upgraded");
        return;
      }
      state.upgraded = outcome.character;
      renderReport(outcome.report);
      output.textContent = JSON.stringify(outcome.character, null, 2);
      copied.textContent = '';
      report.hidden = false;
      reportHeading.focus();
    } catch (error) {
      showMessage([String(error)]);
    } finally {
      setBusy(false);
    }
  }

  function renderReport(r: WordedReport): void {
    const body: HTMLElement[] = [];
    body.push(
      list(
        r.packs.map((p) =>
          p.from === p.to
            ? `${p.name} (${p.id}) stays at ${p.to}.`
            : `${p.name} (${p.id}): ${p.from} → ${p.to}.`,
        ),
      ),
    );

    const section = (title: string, ...content: HTMLElement[]) => {
      body.push(make('h3', title), ...content);
    };

    if (r.errors.length > 0)
      section(
        'Problems',
        make(
          'p',
          'The upgraded character still has these problems. It computes without the broken parts; fix them in your app.',
        ),
        list(r.errors),
      );

    if (r.pending.length > 0)
      section(
        'Choices to make next',
        make('p', 'The player makes these choices next, in their app:'),
        list(r.pending),
      );
    else section('Choices to make next', make('p', 'None: no choice is waiting.'));

    const shown = r.values.filter((v) => v.shown);
    const hidden = r.values.filter((v) => !v.shown);
    const table = (values: typeof r.values) => {
      const t = make('table');
      const head = make('tr');
      for (const h of ['Field', 'Before', 'After']) {
        const th = make('th', h);
        th.scope = 'col';
        head.append(th);
      }
      t.append(make('thead'));
      t.tHead?.append(head);
      const tbody = make('tbody');
      for (const v of values) {
        const row = make('tr');
        const name = make('th', v.name);
        name.scope = 'row';
        name.title = v.field;
        row.append(name, make('td', v.before ?? '(none)'), make('td', v.after ?? '(none)'));
        tbody.append(row);
      }
      t.append(tbody);
      return t;
    };
    if (shown.length > 0) section('Changed values', table(shown));
    else section('Changed values', make('p', 'No value on the sheet changed.'));
    if (hidden.length > 0) {
      const details = make('details');
      details.append(
        make(
          'summary',
          `${hidden.length} more changed ${hidden.length === 1 ? 'value' : 'values'} not shown on the sheet`,
        ),
        table(hidden),
      );
      body.push(details);
    }

    if (r.steps.length > 0) {
      const ul = make('ul');
      for (const s of r.steps) ul.append(make('li', `${s.pack} ${s.from} → ${s.to}: ${s.text}`));
      section('Upgrade steps applied', ul);
    } else
      section(
        'Upgrade steps applied',
        make(
          'p',
          "None: the saved data means the same under the new versions. Only what's computed changed.",
        ),
      );

    if (r.spec)
      section(
        'File format',
        make(
          'p',
          r.spec.steps.length > 0
            ? `The file moved from spec ${r.spec.from} to ${r.spec.to}:`
            : `The file moved from spec ${r.spec.from} to ${r.spec.to}. Its shape didn't change, so it was only re-stamped.`,
        ),
        ...(r.spec.steps.length > 0 ? [list(r.spec.steps)] : []),
      );

    if (r.homebrew.length > 0) section('Homebrew rewritten', list(r.homebrew));

    reportBody.replaceChildren(...body);
  }

  const upgradedJson = () => `${JSON.stringify(state.upgraded, null, 2)}\n`;

  function download(): void {
    if (!state.upgraded) return;
    const blob = new Blob([upgradedJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = make('a');
    a.href = url;
    const id = typeof state.upgraded.id === 'string' ? state.upgraded.id : 'character';
    a.download = `${id.replace(/[^\w.-]+/g, '-')}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function copy(): Promise<void> {
    if (!state.upgraded) return;
    try {
      await navigator.clipboard.writeText(upgradedJson());
      copied.textContent = 'Copied.';
    } catch {
      copied.textContent = "Couldn't copy: select the JSON below and copy it.";
    }
  }

  async function readFile(file: File | undefined): Promise<void> {
    if (!file) return;
    try {
      await read(await file.text());
    } catch (error) {
      showMessage([String(error)], "That file can't be read");
    }
  }

  input.addEventListener('change', () => void readFile(input.files?.[0]));
  el<HTMLButtonElement>(root, '[data-read]').addEventListener('click', () => {
    void read(paste.value);
  });
  el<HTMLButtonElement>(root, '[data-example]').addEventListener('click', () => {
    paste.value = JSON.stringify(example, null, 2);
    void read(paste.value);
  });
  run.addEventListener('click', () => void upgradeNow());
  el<HTMLButtonElement>(root, '[data-download]').addEventListener('click', download);
  el<HTMLButtonElement>(root, '[data-copy]').addEventListener('click', () => void copy());

  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.dataset.over = 'true';
  });
  drop.addEventListener('dragleave', () => delete drop.dataset.over);
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    delete drop.dataset.over;
    void readFile(e.dataTransfer?.files[0]);
  });
}
