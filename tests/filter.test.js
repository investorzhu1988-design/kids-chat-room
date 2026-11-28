import assert from 'node:assert/strict';
import test from 'node:test';
import { containsLink, filterProfanity, hasProfanity, sanitize, STAR } from '../server/filter.js';

test('leaves ordinary words alone', () => {
  const samples = [
    'hello',
    'Hello there',
    'classic assignment',
    'pass the crayons',
    'Essex cucumber shiitake',
    'Ashley wants a snack',
    'I like dogs',
    'Scunthorpe',
    'document the title',
  ];
  for (const sample of samples) {
    assert.equal(filterProfanity(sample), sample, sample);
    assert.equal(hasProfanity(sample), false, sample);
  }
});

test('stars whole bad words, spaced letters, repeats, and leet', () => {
  assert.equal(filterProfanity('What the hell'), `What the ${STAR}`);
  assert.equal(filterProfanity('f.u.c.k'), STAR);
  assert.equal(filterProfanity('fuuuuck'), STAR);
  assert.equal(filterProfanity('sh1t'), STAR);
  assert.equal(filterProfanity('a$$'), STAR);
  assert.equal(hasProfanity('Ass'), true);
  assert.equal(hasProfanity('Ashley'), false);
});

test('detects links and leaves normal sentences', () => {
  assert.equal(containsLink('I like dogs.'), false);
  assert.equal(containsLink('end.'), false);
  assert.equal(containsLink('https://example.com/hi'), true);
  assert.equal(containsLink('www.example.com'), true);
  assert.equal(containsLink('look at example.com please'), true);
  assert.equal(containsLink('mail me a@b.com'), true);
  assert.equal(containsLink('javascript:alert(1)'), true);
  assert.equal(containsLink('metadata: keep this'), false);
});

test('strips tags and control characters', () => {
  assert.equal(sanitize('see <a href="https://evil.com">this</a>'), 'see this');
  assert.equal(sanitize('hi\u0000 there'), 'hi there');
});
