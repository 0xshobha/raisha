import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { Night } from '../showcase/Night.tsx';
import { SampleGate } from '../src/SampleGate.tsx';

for (const component of [Night, SampleGate]) {
  test(component.name + ' links to the analyzed patch even when the draft changes', () => {
    const dom = new JSDOM(renderToStaticMarkup(createElement(component)));
    const links = Array.from(dom.window.document.links, (a) => a.getAttribute('href'));
    assert.ok(
      links.includes('https://github.com/0xshobha/raisha/commit/1c40191fb9104808e12ff47b1235a6e89405e882'),
    );
    assert.ok(!links.some((url) => url?.includes('/pull/1')));
    dom.window.close();
  });
}
