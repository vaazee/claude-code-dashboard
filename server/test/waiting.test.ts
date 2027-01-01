import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endsWithQuestion, findOpenQuestion } from '../src/lib/waiting.ts';

const say = (text: string) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const call = (id: string, name: string) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name }] } });
const result = (id: string) => JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id }] } });
const user = (content: string) => JSON.stringify({ type: 'user', message: { content } });

test('a finished turn is not waiting; one that ends by asking is', () => {
  assert.equal(findOpenQuestion([user('hi'), say('All done.')]), null);
  assert.equal(findOpenQuestion([user('hi'), say('Done.\n\nWant me to push it?')]), 'message');
  assert.equal(findOpenQuestion([say('Want me to push it?'), user('yes')]), null);
  assert.equal(findOpenQuestion([say('Want me to push it?'), call('a', 'Bash'), result('a')]), null, 'asked before more work');
});

test('question cards and plan approvals wait until answered, even beside other calls', () => {
  assert.equal(findOpenQuestion([call('a', 'AskUserQuestion')]), 'card');
  assert.equal(findOpenQuestion([call('p', 'ExitPlanMode')]), 'card');
  assert.equal(findOpenQuestion([call('a', 'AskUserQuestion'), result('a'), say('Thanks, done.')]), null);
  assert.equal(findOpenQuestion([call('a', 'AskUserQuestion'), call('b', 'Read'), result('b')]), 'card');
});

test('only the closing paragraph counts, and not code or URLs', () => {
  assert.equal(endsWithQuestion('Why did it fail? A typo.\n\nFixed now.'), false);
  assert.equal(endsWithQuestion('See https://x.test/?a=1 and `a ? b : c`.'), false);
  assert.equal(endsWithQuestion('**Shall I commit?**'), true);
});

test('bookkeeping and broken lines are ignored', () => {
  assert.equal(findOpenQuestion([say('Ship it?'), JSON.stringify({ type: 'ai-title' }), '{"cut', '']), 'message');
});

test("the Claude app's wrap-up question counts, though the closing text follows it", () => {
  const wrap = (input: object) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'w', name: 'mcp__ccd_turn__wrap_up', input }] } });
  assert.equal(findOpenQuestion([user('go'), wrap({ recap: 'Done', ask: 'Push it?' }), result('w'), say('All done.')]), 'message');
  assert.equal(findOpenQuestion([user('go'), wrap({ recap: 'Done' }), result('w'), say('All done.')]), null);
  assert.equal(findOpenQuestion([wrap({ recap: 'Done', ask: 'Push it?' }), result('w'), say('All done.'), user('yes'), say('Pushed.')]), null, 'answered');
});
