import { expect, test } from 'claude-code/testing'

import { triggered } from '../hooks/register'

test('a plain prompt, however long, is left alone', () => {
  expect(triggered('word '.repeat(500))).toBe(undefined)
})

test('the ?? prefix asks for brain-dump and is taken off the text', () => {
  expect(triggered('?? sửa lỗi đăng nhập')).toBe('sửa lỗi đăng nhập')
  expect(triggered('  ??fix the login bug ')).toBe('fix the login bug')
})

test('?? on its own gives empty text, so the help is shown', () => {
  expect(triggered('??')).toBe('')
})

test('?? in the middle of a prompt does not trigger', () => {
  expect(triggered('why does this fail ?? it worked yesterday')).toBe(undefined)
})
