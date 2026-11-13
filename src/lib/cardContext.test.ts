import { describe, expect, it } from 'vitest';
import { splitContext } from './cardContext';

describe('splitContext', () => {
  it('moves a trailing parenthetical into the context', () => {
    // given a task line that explains an acronym in parentheses at the end
    const line = 'Check if everyone filed their GRAD (GRAD is our performance calibration process)';

    // when splitting it
    const result = splitContext(line);

    // then the title is short and the explanation becomes the context
    expect(result).toEqual({ title: 'Check if everyone filed their GRAD', context: 'GRAD is our performance calibration process' });
  });

  it('keeps nested parentheses inside the context', () => {
    // given a trailing parenthetical that itself holds parentheses
    const line = 'Prep the offsite (agenda lives in the team doc (the pinned one))';

    // when splitting it
    const result = splitContext(line);

    // then the whole outer parenthetical is the context
    expect(result).toEqual({ title: 'Prep the offsite', context: 'agenda lives in the team doc (the pinned one)' });
  });

  it('leaves a line alone when the parentheses are not at the end', () => {
    // given a line with a parenthetical in the middle
    const line = 'Ask Sam (design) about the logo';

    // when splitting it
    const result = splitContext(line);

    // then the whole line is the title
    expect(result).toEqual({ title: 'Ask Sam (design) about the logo' });
  });

  it('leaves a line alone when it is nothing but a parenthetical', () => {
    // given a line that is only parentheses
    const line = '(remember the dentist)';

    // when splitting it
    const result = splitContext(line);

    // then the whole line is the title
    expect(result).toEqual({ title: '(remember the dentist)' });
  });

  it('drops empty parentheses from the title', () => {
    // given a line ending in empty parentheses
    const line = 'Renew the passport ()';

    // when splitting it
    const result = splitContext(line);

    // then the title has no context and no stray parentheses
    expect(result).toEqual({ title: 'Renew the passport' });
  });
});
