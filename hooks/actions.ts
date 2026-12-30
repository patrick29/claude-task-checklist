import type { Strings } from './strings'

export type Described = { text: string; file?: string; command?: string }

export function shorten(text: string, max: number): string {
  const chars = Array.from(text.trim().replace(/\s+/g, ' '))
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max - 1).join('')}…`
}

const fileName = (path: unknown) => String(path ?? '').split(/[\\/]/).at(-1) ?? ''

// What a tool call does, in words.
export function describeCall(tool: string, input: Record<string, unknown>, s: Strings): Described {
  const short = (value: unknown) => shorten(String(value ?? ''), 60)
  switch (tool) {
    case 'Bash':
    case 'PowerShell': {
      const command = shorten(String(input.description || input.command || tool), 80)
      return { text: command, command }
    }
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit': {
      const file = fileName(input.file_path ?? input.notebook_path)
      return { text: s.does.edit(file), file }
    }
    case 'Write':
      return { text: s.does.write(fileName(input.file_path)), file: fileName(input.file_path) }
    case 'Read':
      return { text: s.does.read(fileName(input.file_path)) }
    case 'Grep':
    case 'Glob':
      return { text: s.does.search(short(input.pattern)) }
    case 'WebSearch':
      return { text: s.does.web(short(input.query)) }
    case 'WebFetch':
      return { text: s.does.fetch(short(input.url)) }
    case 'Agent':
      return { text: s.does.agent(short(input.description)) }
    case 'Skill':
      return { text: s.does.skill(short(input.skill)) }
    case 'ToolSearch':
      return { text: s.does.tools }
    case 'AskUserQuestion':
      return { text: s.does.ask }
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(tool)
  if (!mcp) return { text: tool }
  const [server, name] = [mcp[1]!, mcp[2]!].map(part => part.replace(/[_-]/g, ' '))
  // A claude.ai connector has a UUID where others have a name.
  return { text: /^[0-9a-f-]{36}$/.test(mcp[1]!) ? name! : `${name} (${server})` }
}

const FAILED = /^(?:[✖✗✘×]|not ok\b|FAIL|\w*Error:)/
// Nothing about the error: the exit code, and what a test run prints around its failures.
const NOISE = /^(?:Exit code \d+$|[✔✓▶ℹ#]|ok \d|PASS\b|TAP version)/

// The line that names a failure, else the first one that is not noise.
export function errorLine(text: string, s: Strings): string {
  const lines = text
    .replace(/<\/?[a-z_]+>/g, '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
  return shorten(lines.find(line => FAILED.test(line)) ?? lines.find(line => !NOISE.test(line)) ?? lines[0] ?? s.unknownError, 100)
}

// The line where jest and vitest, then pytest, sum up a run.
const SUMMARY = [/^\s*Tests:?\s+(.*\d+ (?:passed|failed).*)$/m, /^=+ (.*\d+ (?:passed|failed|error).*) in [\d.]+s/m]

export function testSummary(output: string): { passed: number; total: number } | undefined {
  const line = SUMMARY.map(shape => shape.exec(output)?.[1]).find(Boolean)
  if (line) {
    const tally = [...line.matchAll(/(\d+) (passed|failed|errors?|skipped|todo|xfailed|xpassed)/g)]
    const sum = (list: typeof tally) => list.reduce((n, found) => n + Number(found[1]), 0)
    return { passed: sum(tally.filter(found => found[2] === 'passed')), total: sum(tally) }
  }
  // node:test puts each count on a line of its own.
  const node = (name: string) => new RegExp(`^[#ℹ] ${name} (\\d+)`, 'm').exec(output)?.[1]
  const total = Number(node('tests') ?? 0)
  return total > 0 ? { passed: Number(node('pass') ?? 0), total } : undefined
}

// claude-haiku-5-5 reads "Haiku 5.5"; an id of another shape stays as it came.
export const modelName = (id: string) =>
  id.replace(/^claude-([a-z])([a-z]+)-(\d+)-(\d+)(-.*)?$/, (_, first, rest, major, minor) => `${first.toUpperCase()}${rest} ${major}.${minor}`)
