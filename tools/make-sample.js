// SPDX-License-Identifier: AGPL-3.0-only
// Makes sample.js, the practice project: node tools/make-sample.js
// Everything in it is made up. No real person was interviewed, and no real garden is meant.
const fs = require('fs'), path = require('path');
const S = require('../store.js'), P = require('../project-file.js'), T = require('../transcript.js');

const ONE = `This interview is made up. It is here so that you can practice.

Interviewer: Thank you for talking with me about the community garden. How did you first hear about it?

Gardener A: There was a paper sign at the bus stop. I walked past it for about three weeks before I went in. I did not know if it was for people like me. I had never grown anything.

Interviewer: What made you go in?

Gardener A: Somebody waved. That was all. A woman with a watering can waved at me through the fence, and I thought, well, now I have to say hello.

Interviewer: What was the first month like?

Gardener A: Hard. I planted everything too close together, and half of it died. I almost stopped coming. But the man in the next plot gave me some of his seedlings, and he did not make me feel foolish about it.

Interviewer: Did you know the other gardeners before?

Gardener A: No. I have lived on that street for nine years, and I knew two neighbors by name. Now I know maybe twenty. When I was sick in the spring, three of them watered my plot. I had not asked anyone.

Interviewer: Is there anything that makes it difficult to take part?

Gardener A: The meetings. They are on Tuesday evenings, and I work on Tuesday evenings. So the decisions get made, and I hear about them later. They moved the compost next to my plot, and nobody told me.

Interviewer: What would you tell someone who is thinking about joining?

Gardener A: Go on a Saturday morning, because that is when people are there. And do not wait three weeks like I did.`;
const TWO = `This interview is made up too. Nothing in it is tagged yet, so you can try it yourself.

Interviewer: How long have you been part of the garden?

Gardener B: Since the start, so four years. There were six of us and a lot of broken glass. We spent the whole first summer just cleaning.

Interviewer: What has changed since then?

Gardener B: The waiting list. We have thirty plots and about fifty people who want one. I am proud of that, but I do not like telling people no.

Interviewer: How do you decide who gets a plot?

Gardener B: By date. It sounds fair. But the people who hear about it first are the ones who already know us, so the list looks a lot like the people who are already here. We have talked about that, and we have not solved it.

Interviewer: What do new gardeners find hard?

Gardener B: They think everyone else knows what they are doing. We do not. My tomatoes failed two years in a row. I tell every new person about my tomatoes.

Interviewer: What keeps you coming back?

Gardener B: I had just moved here, and I did not know anyone. I needed somewhere to be in the evenings. People here talk to you, or they leave you alone, and they seem to know which one you need.

Interviewer: What do you worry about?

Gardener B: The land is not ours. The city can take it back with ninety days of notice. Every spring I plant anyway.`;
const CODES = [
  ['Feeling welcome', 'Something a person or a place does that makes it easier to come in, or to stay.', 'Use it for small signs too, such as a wave.'],
  ['Not sure I belong', 'Doubt about being the right kind of person for the garden.', 'Use it when the person doubts themselves. Do not use it for rules that keep people out.'],
  ['Help between neighbors', 'Gardeners help each other, with or without being asked.', ''],
  ['Left out of decisions', 'Something is decided without the person, or they hear about it afterward.', '']];
const TAGS = [
  ['I did not know if it was for people like me. I had never grown anything.', ['Not sure I belong'], ''],
  ['A woman with a watering can waved at me through the fence', ['Feeling welcome'], 'This is the moment that changes things. Look for a moment like it in the second interview.'],
  ['the man in the next plot gave me some of his seedlings, and he did not make me feel foolish about it', ['Feeling welcome', 'Help between neighbors'], ''],
  ['When I was sick in the spring, three of them watered my plot. I had not asked anyone.', ['Help between neighbors'], ''],
  ['So the decisions get made, and I hear about them later.', ['Left out of decisions'], '']];

(async () => {
  const s = S.createStore(S.memoryBackend()), must = r => { if (!r || r.error) throw new Error(r ? r.error : 'nothing came back'); return r; };
  const p = must(await s.create('Practice project: a community garden')).project.id;
  must(await s.setProjectMemo(p, 'This is a practice project. Both interviews are made up.\n\nThe question: What helps people join a community garden, and what keeps them away?\n\nThe first interview has some tags already. The second one has none, so you can try it yourself. You can change or delete anything here.'));
  const add = async (name, text) => must(await s.addFile(p, { name, text, words: T.countWords(text), bytes: Buffer.byteLength(text) })).file.id;
  const f = await add('Interview 1 (made up).txt', ONE); await add('Interview 2 (made up).txt', TWO);
  const ids = {};
  for (const [name, description, rule] of CODES) { ids[name] = must(await s.createCode(p, name)).code.id; must(await s.updateCode(ids[name], { description: rule ? description + ' ' + rule : description })); }
  for (const [quote, names, memo] of TAGS) {
    const start = ONE.indexOf(quote); if (start < 0 || ONE.indexOf(quote, start + 1) >= 0) throw new Error('Not there exactly once: ' + quote);
    must(await s.addCodings(p, f, names.map(n => ids[n]), { start, end: start + quote.length }));
    if (memo) must(await s.setPassageMemo(p, f, start, start + quote.length, memo));
  }
  const file = must(P.encode(must(await s.exportProject(p)).data));
  fs.writeFileSync(path.join(__dirname, '..', 'sample.js'), '// The practice project, as a project file. Made by tools/make-sample.js. Everything in it is made up.\nwindow.MarginSample = ' + JSON.stringify(file.text).replace(/</g, '\\u003c') + ';\n');
})().catch(e => { console.error(e); process.exit(1); });
