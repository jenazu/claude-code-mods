import { expect, test } from 'claude-code/testing'

import { minutesOf } from '../hooks/register'

test('the keep-warm length is read from the answer or the typed argument', async () => {
  expect(minutesOf('2h (mặc định) · 2 ping ≈ 24k token')).toBe(120)
  expect(minutesOf('40 phút (mặc định) · 9 ping')).toBe(40)
  expect(minutesOf('15 phút')).toBe(15)
  expect(minutesOf('25')).toBe(25)
  expect(minutesOf('1h')).toBe(60)
  expect(minutesOf('1,5h')).toBe(90)
  expect(minutesOf('1h30')).toBe(90)
  expect(minutesOf('2 giờ')).toBe(120)
  expect(minutesOf('8h · 8 ping')).toBe(480)
  // Never past the eight-hour ceiling, whatever is typed.
  expect(minutesOf('5000')).toBe(480)
  expect(minutesOf('Huỷ')).toBeUndefined()
  expect(minutesOf('soon')).toBeUndefined()
  expect(minutesOf('0')).toBeUndefined()
})
