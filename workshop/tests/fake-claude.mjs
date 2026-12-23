/**
 * Stands in for Claude Code in tests, so they are quick and don't use anyone's plan.
 *
 * WORKSHOP_FAKE can point to a module that exports `reply({ prompt, images, schema, system })`, and
 * returns the answer. It can throw to fail. Without it, the answer is made up to fit the schema.
 * WORKSHOP_FAKE_STATE can be `signed-out` or `limit`.
 */
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const state = process.env.WORKSHOP_FAKE_STATE;

function sample(schema) {
  if (schema.enum) return schema.enum[0];
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  if (type === 'object')
    return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([k, v]) => [k, sample(v)]));
  if (type === 'array') return [sample(schema.items ?? { type: 'string' })];
  if (type === 'number' || type === 'integer') return schema.minimum ?? 1;
  if (type === 'boolean') return true;
  return type === 'null' ? null : 'Sample';
}

if (args.includes('--version')) console.log('9.9.9 (Claude Code)');
else if (args.includes('--help')) console.log('--safe-mode --no-session-persistence --tools --json-schema');
else if (args[0] === 'auth') process.exitCode = state === 'signed-out' ? 1 : 0;
else {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const { content } = JSON.parse(input).message;
  const schema = after('--json-schema') && JSON.parse(after('--json-schema'));
  const say = (m) => console.log(JSON.stringify({ type: 'result', ...m }));
  const fail = (result) => {
    say({ subtype: 'success', is_error: true, result });
    process.exitCode = 1;
  };
  if (after('--tools') !== '') fail('The stand-in only answers when every tool is off');
  else if (state === 'signed-out') fail('Not logged in · Please run /login');
  else if (state === 'limit') fail('You’ve hit your usage limit');
  else {
    try {
      const ask = {
        prompt: content.find((c) => c.type === 'text').text,
        images: content.filter((c) => c.type === 'image').map((c) => c.source),
        system: after('--system-prompt'),
        schema,
        args,
      };
      const custom = process.env.WORKSHOP_FAKE && (await import(pathToFileURL(process.env.WORKSHOP_FAKE).href));
      const answer = custom ? await custom.reply(ask) : schema ? sample(schema) : 'Sample answer.';
      say({
        subtype: 'success',
        is_error: false,
        result: typeof answer === 'string' ? answer : JSON.stringify(answer),
        ...(schema && { structured_output: answer }),
      });
    } catch (err) {
      fail(String(err));
    }
  }
}
