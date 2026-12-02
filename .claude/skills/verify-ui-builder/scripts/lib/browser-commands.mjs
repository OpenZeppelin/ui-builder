/**
 * Browser command vocabulary shared by the driver server (executes) and the CLI client (parses).
 *
 * Commands (all act on the active tab, which is the most recently opened one):
 *   open <url|/path>                 navigate (relative paths resolve against VUB_APP_URL)
 *   click|hover|check <locator>      act on one element
 *   fill <locator> --value V         replace an input's value
 *   press --key K [<locator>]        press a key (on the element, or the page)
 *   select <locator> --value V       choose a native <select> option
 *   upload <locator> --file F        set a file input
 *   wait <locator> [--state hidden]  wait until visible (default) / hidden / attached / detached
 *   download <locator> [--out DIR]   click and save the triggered download, prints its path
 *   text <locator>                   print the element's inner text
 *   count <locator>                  print how many elements match
 *   snapshot [<locator>] [--out F]   ARIA snapshot (stdout, or a file under evidence/)
 *   screenshot --out F [--full]      PNG under evidence/ (every --out must stay inside evidence/)
 *   url                              print the active tab's URL
 *   eval <js>                        read-only observation only (never drive the app with it)
 *   reload                           reload the active tab
 *
 * Locator flags (combine with --exact, --nth N, --within ROLE):
 *   --role R [--name N] | --text T | --label L | --placeholder P | --testid ID | --css SEL
 *   --within ROLE scopes the search to the first element with that ARIA role: `main` skips the
 *   sidebar's same-named buttons (e.g. its `Export`), `dialog` targets an open dialog.
 * Common: --timeout MS (default 30000)
 */
import fs from 'node:fs';
import path from 'node:path';

export class CommandError extends Error {}

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  const positional = [];
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const key = arg.slice(2);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith('--')) flags[key] = true;
    else flags[key] = rest[++i];
  }
  return { command, flags, positional };
}

const LOCATOR_KEYS = ['role', 'text', 'label', 'placeholder', 'testid', 'css'];
const hasLocator = (flags) => LOCATOR_KEYS.some((key) => flags[key]);

function buildLocator(page, flags) {
  const exact = Boolean(flags.exact);
  const scope = flags.within ? page.getByRole(flags.within).first() : page;
  let locator;
  if (flags.role) locator = scope.getByRole(flags.role, flags.name ? { name: flags.name, exact } : {});
  else if (flags.text) locator = scope.getByText(flags.text, { exact });
  else if (flags.label) locator = scope.getByLabel(flags.label, { exact });
  else if (flags.placeholder) locator = scope.getByPlaceholder(flags.placeholder, { exact });
  else if (flags.testid) locator = scope.getByTestId(flags.testid);
  else if (flags.css) locator = scope.locator(flags.css);
  else throw new CommandError(`a locator flag is required (--${LOCATOR_KEYS.join('/--')})`);
  return flags.nth !== undefined ? locator.nth(Number(flags.nth)) : locator;
}

/** Resolves an --out path inside the run's evidence dir; anything that escapes it is refused. */
function evidencePath(evidenceDir, requested) {
  const root = path.resolve(evidenceDir);
  const target = path.resolve(root, requested);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new CommandError(`--out must stay inside the run's evidence dir (${root}): ${requested}`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  return target;
}

function requireFlag(flags, name, command) {
  if (flags[name] === undefined || flags[name] === true) {
    throw new CommandError(`${command} needs --${name} <value>`);
  }
  return String(flags[name]);
}

/**
 * Executes one command against `page` and returns the text to print (possibly empty).
 * @param {import('playwright').Page} page
 * @param {{command: string, flags: object, positional: string[]}} args
 * @param {{appUrl?: string, evidenceDir: string}} env
 */
export async function runCommand(page, { command, flags, positional }, env) {
  const timeout = Number(flags.timeout ?? 30000);
  page.setDefaultTimeout(timeout);
  const target = () => buildLocator(page, flags);

  switch (command) {
    case 'open': {
      const dest = positional[0] ?? '/';
      if (!/^https?:/.test(dest) && !env.appUrl) throw new CommandError('no app URL in this run; pass an absolute URL');
      const url = /^https?:/.test(dest) ? dest : new URL(dest, env.appUrl).href;
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
      return page.url();
    }
    case 'reload':
      await page.reload({ waitUntil: 'domcontentloaded', timeout });
      return page.url();
    case 'click':
      await target().click();
      return '';
    case 'hover':
      await target().hover();
      return '';
    case 'check':
      await target().check();
      return '';
    case 'fill':
      await target().fill(requireFlag(flags, 'value', 'fill'));
      return '';
    case 'press': {
      const key = requireFlag(flags, 'key', 'press');
      await (hasLocator(flags) ? target().press(key) : page.keyboard.press(key));
      return '';
    }
    case 'select':
      await target().selectOption(requireFlag(flags, 'value', 'select'));
      return '';
    case 'upload':
      await target().setInputFiles(requireFlag(flags, 'file', 'upload'));
      return '';
    case 'wait': {
      // Responsive layouts render hidden duplicates (e.g. the mobile stepper); wait for a visible one.
      const state = flags.state ?? 'visible';
      const locator = state === 'visible' ? target().filter({ visible: true }) : target();
      await locator.first().waitFor({ state, timeout });
      return '';
    }
    case 'download': {
      const [download] = await Promise.all([page.waitForEvent('download', { timeout }), target().click()]);
      const outDir = evidencePath(env.evidenceDir, flags.out ?? 'downloads');
      fs.mkdirSync(outDir, { recursive: true });
      const saved = path.join(outDir, path.basename(download.suggestedFilename()));
      await download.saveAs(saved);
      return saved;
    }
    case 'text':
      return target().filter({ visible: true }).first().innerText();
    case 'count':
      return String(await target().count());
    case 'snapshot': {
      const root = hasLocator(flags) ? target().first() : page.locator('body');
      const yaml = await root.ariaSnapshot({ timeout });
      if (!flags.out) return yaml;
      const out = evidencePath(env.evidenceDir, flags.out);
      fs.writeFileSync(out, `# url: ${page.url()}\n${yaml}\n`);
      return out;
    }
    case 'screenshot': {
      const out = evidencePath(env.evidenceDir, requireFlag(flags, 'out', 'screenshot'));
      await page.screenshot({ path: out, fullPage: Boolean(flags.full) });
      return out;
    }
    case 'url':
      return page.url();
    case 'eval': {
      // page.evaluate has no timeout of its own; bound it so a hung promise cannot block the driver.
      const result = await Promise.race([
        page.evaluate(positional.join(' ')),
        new Promise((_, reject) =>
          setTimeout(() => reject(new CommandError(`eval timed out after ${timeout}ms`)), timeout)
        ),
      ]);
      return typeof result === 'string' ? result : JSON.stringify(result, null, 2);
    }
    default:
      throw new CommandError(`unknown command '${command}' (see scripts/lib/browser-commands.mjs)`);
  }
}
