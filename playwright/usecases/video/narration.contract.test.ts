// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkNarration } from './narration';

function line(say: string, direction = 'warm') {
  return { say, marked: `[${direction}] ${say}` };
}

// Three calm words out of ten. The second step has no named action.
function script(at: string | string[] = 'choose') {
  return {
    opening: line('Welcome to Acme.', 'calm'),
    steps: {
      'Select account': { ...line('Choose your account.'), at },
      'Open notes': line('Open notes.'),
    },
    closing: line('All done.'),
  };
}

function words(count: number) {
  return `${Array(count).fill('notes').join(' ')}.`;
}

function paced(before: number) {
  return {
    opening: line(words(10), 'relaxed'),
    steps: {
      Wait: line(words(before - 10)),
      Submit: { ...line('Press continue.'), at: 'continue' },
    },
    closing: line(words(7)),
  };
}

describe('script and use-case correspondence', () => {
  it('accepts matching titles and ordered anchors despite case and punctuation', () => {
    const story = script(['CHOOSE', 'Account']);
    story.steps['Select account'].marked = '[warm] choose your account!';

    expect(checkNarration(story, ['Select account', 'Open notes'])).toEqual([]);
  });

  it.each([
    { issue: 'missing', titles: ['Select account', 'Open notes', 'Save'] },
    { issue: 'extra', titles: ['Select account'] },
    { issue: 'reordered', titles: ['Open notes', 'Select account'] },
  ])('rejects a script with $issue steps', ({ titles }) => {
    expect(checkNarration(script(), titles)).toEqual([
      expect.stringMatching(/^its steps are not those of the use case, in order: "[^"]+"(?:, "[^"]+")*$/),
    ]);
  });

  it('requires approved words in the opening', () => {
    const story = script();
    story.opening.say = '';

    expect(checkNarration(story)).toContain('opening: "say" and "marked" must both have words');
  });

  it('requires marked words in the closing', () => {
    const story = script();
    story.closing.marked = '';

    expect(checkNarration(story)).toContain('closing: "say" and "marked" must both have words');
  });

  it('identifies the step without an initial direction', () => {
    const story = script();
    story.steps['Open notes'].marked = 'Open notes.';

    expect(checkNarration(story)).toContain('step "Open notes": "marked" does not start with a direction');
  });

  it.each([{ direction: 'very happy' }, { direction: 'amazed' }])(
    'rejects [$direction] because it makes the voice laugh',
    ({ direction }) => {
      const story = script();
      story.closing = line('All done.', direction);

      expect(checkNarration(story)).toContain(`closing: "[${direction}]" makes the voice laugh`);
    },
  );

  it('identifies a direction inside a sentence', () => {
    const story = script();
    story.opening.marked = '[calm] Welcome [clear] to Acme.';

    expect(checkNarration(story)).toContain('opening: "[clear]" is not at the start of a sentence');
  });

  it('reports changed words instead of pace and calm problems', () => {
    const story = paced(26);
    story.opening = line(words(10));
    story.steps.Submit.marked = '[warm] Choose continue.';

    expect(checkNarration(story)).toEqual(['step "Submit": the words of "marked" are not those of "say"']);
  });

  it('quotes an unsayable word in its step', () => {
    const story = script();
    story.steps['Open notes'] = line('Open — notes.');

    expect(checkNarration(story)).toContain('step "Open notes": "—" cannot be said');
  });
});

describe('named actions and typing time', () => {
  it.each([
    { name: 'rejects an anchor missing from the spoken line', at: 'save', bad: 'save' },
    { name: 'rejects anchors in reverse order', at: ['account', 'choose'], bad: 'choose' },
    { name: 'rejects two anchors for a word spoken only once', at: ['choose', 'choose'], bad: 'choose' },
  ])('$name', ({ at, bad }) => {
    expect(checkNarration(script(at))).toEqual([
      `step "Select account": "at" names "${bad}", which is not a word of "say" in this order`,
    ]);
  });

  // Each step has fourteen words. Six calm opening words keep the mix in range.
  function action(say: string, at: string | string[] = 'continue') {
    return {
      opening: line('Welcome to the team notes portal.', 'thoughtful'),
      steps: { Submit: { ...line(say), at } },
      closing: line('Done.'),
    };
  }

  it('six words are too few for one field even if the next click is later', () => {
    const story = action('Enter your email and then choose continue to open the notes for your team.', ['continue', 'open']);

    expect(checkNarration(story)).toEqual(['step "Submit": "continue" comes after 6 words, and the typing before it needs 7']);
  });

  it('accepts exactly seven words before a one-field click', () => {
    const story = action('Enter your email address and then choose continue to open the notes for everyone.');

    expect(checkNarration(story)).toEqual([]);
  });

  it('twelve words are too few for two fields', () => {
    const story = action('Type your email and password into the form and then click on continue now.');

    expect(checkNarration(story)).toEqual([
      'step "Submit": "continue" comes after 12 words, and the typing before it needs 13',
    ]);
  });

  it('accepts exactly thirteen words before a two-field click', () => {
    const story = action('Fill in your phone and code in the form and then click on continue.');

    expect(checkNarration(story)).toEqual([]);
  });

  it('mentioning a password without instructing entry needs no typing time', () => {
    const story = action('Your password works. Click continue to open the latest team notes in your portal.');

    expect(checkNarration(story)).toEqual([]);
  });
});

describe('approved text for public videos', () => {
  const syntheticToken = [{ alg: 'HS256', typ: 'JWT' }, { sub: 'example' }, 'signature']
    .map((part) => btoa(JSON.stringify(part)))
    .join('.');

  it.each([
    { text: 'alex@elsewhere.org', problem: 'an email address outside example.com' },
    { text: syntheticToken, problem: 'a token' },
    { text: 'ABC-123', problem: 'a ticket id' },
    { text: '$25', problem: 'a price' },
    { text: 'v1.2.3', problem: 'a version number' },
  ])('flags $problem in the opening line', ({ text, problem }) => {
    const story = script();
    story.opening = line(`Use ${text} here.`, 'calm');

    expect(checkNarration(story)).toContain(`opening: "say" has ${problem}`);
  });

  it('permits an example.com address and a plain number', () => {
    const story = script();
    story.opening = line('Use alex@example.com now.', 'calm');
    story.steps['Open notes'] = line('Read 3.');

    expect(checkNarration(story)).toEqual([]);
  });
});

describe('calm share by word, not by line or sentence', () => {
  it.each([
    { outcome: 'rejects', count: 26, direction: 'clear', valid: false },
    { outcome: 'accepts', count: 27, direction: 'quiet and clear', valid: true },
    { outcome: 'accepts', count: 31, direction: 'serious', valid: true },
    { outcome: 'rejects', count: 32, direction: 'relaxed', valid: false },
  ])('$outcome a script with $count calm words out of 100', ({ count, direction, valid }) => {
    const calm = `Read. ${words(count - 1)}`;
    const rest = words(98 - count);
    const story = {
      opening: line('Welcome.'),
      steps: {
        Read: { say: `${calm} ${rest}`, marked: `[${direction}] ${calm} [warm] ${rest}`, at: 'read' },
      },
      closing: line('Done.'),
    };

    expect(checkNarration(story)).toEqual(
      valid ? [] : [`${count}.0 % of the words have a calm direction, and the voice needs 27 to 31 %`],
    );
  });
});

describe('pace before the first anchored step', () => {
  const overLimit = '26 words come before the first action, and at most 25 may';

  it('accepts 25 words and excludes the entire anchored step', () => {
    expect(checkNarration(paced(25))).toEqual([]);
  });

  it('counts the opening and a preceding unanchored step', () => {
    expect(checkNarration(paced(26))).toEqual([overLimit]);
  });

  it('accepts a reason for a longer wait', () => {
    const story = { ...paced(26), still: 'The viewer needs time to read the notice.' };

    expect(checkNarration(story)).toEqual([]);
  });

  it('an empty explanation does not waive the limit', () => {
    const story = { ...paced(26), still: '' };

    expect(checkNarration(story)).toEqual([overLimit]);
  });

  it('counts all unanchored steps but not the closing, then reports the calm share', () => {
    const story = {
      opening: line(words(10)),
      steps: { Wait: line(words(16)), Read: line('Read notes.', 'calm') },
      closing: line(words(7)),
    };

    expect(checkNarration(story)).toEqual([
      '28 words come before the first action, and at most 25 may',
      '5.7 % of the words have a calm direction, and the voice needs 27 to 31 %',
    ]);
  });
});
