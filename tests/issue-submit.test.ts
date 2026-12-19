import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { Issue } from '../showcase/IssueForm.tsx';

test('issue mode and submit actions declare their distinct form behavior', () => {
  const dom = new JSDOM(renderToStaticMarkup(createElement(Issue)));
  const buttons = dom.window.document.querySelectorAll('form button');
  assert.deepEqual(
    Array.from(buttons, (button) => [button.textContent?.trim(), button.getAttribute('type')]),
    [
      ['Paste text', 'button'],
      ['Check issue', 'submit'],
    ],
  );
  dom.window.close();
});
