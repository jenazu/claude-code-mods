import { expect, test } from 'claude-code/testing'

import { routeOf } from '../hooks/register'
import { looksDictated } from '../hooks/voice'

const DICTATED_VI =
  'ừm tôi muốn là sửa cái trang đăng nhập kiểu như là khi người dùng nhập sai mật khẩu thì nó phải báo lỗi rõ ràng hơn ' +
  'chứ bây giờ nó chỉ hiện cái thông báo chung chung thôi ờ với lại cái nút quên mật khẩu cũng không bấm được trên điện thoại ' +
  'nữa thì là bạn xem giúp tôi luôn nhé'

const DICTATED_EN =
  'so um I want to fix the the login page you know when someone types the wrong password it should say what went wrong ' +
  'instead of that generic message and uh the forgot password button also does not work on phones so please look at that too'

const TYPED_VI =
  'Sửa trang đăng nhập: khi nhập sai mật khẩu phải báo lỗi rõ ràng. Hiện tại chỉ có thông báo chung chung. ' +
  'Nút quên mật khẩu không bấm được trên điện thoại. Kiểm tra cả hai lỗi này. Viết test cho từng trường hợp. ' +
  'Không đổi giao diện các trang khác. Báo lại cho tôi những file đã sửa.'

const TYPED_CODE = `Fix src/auth/login.ts so a wrong password returns { error: "bad_password" }. ${'Keep the rest as it is. '.repeat(8)}`

test('dictated prompts in Vietnamese and English are recognised', () => {
  expect(looksDictated(DICTATED_VI)).toBe(true)
  expect(looksDictated(DICTATED_EN)).toBe(true)
})

test('typed prompts, short prompts and prompts with code are not', () => {
  expect(looksDictated(TYPED_VI)).toBe(false)
  expect(looksDictated(TYPED_CODE)).toBe(false)
  expect(looksDictated('ừm sửa lỗi đăng nhập giúp tôi')).toBe(false)
  expect(looksDictated(`${DICTATED_VI}\nvà thêm dòng này`)).toBe(false)
})

test('a dictated prompt is refined by itself, a typed one is sent', () => {
  expect(routeOf(DICTATED_VI)).toEqual({ kind: 'refine', text: DICTATED_VI, isVoice: true })
  expect(routeOf(TYPED_VI)).toEqual({ kind: 'send', text: TYPED_VI })
})

test('!! sends a dictated prompt as it is, ?? asks for brain-dump on a typed one', () => {
  expect(routeOf(`!! ${DICTATED_VI}`)).toEqual({ kind: 'send', text: DICTATED_VI })
  expect(routeOf('?? sửa lỗi đăng nhập')).toEqual({ kind: 'refine', text: 'sửa lỗi đăng nhập', isVoice: false })
})

test('with the voice switch off, a dictated prompt is sent', () => {
  expect(routeOf(DICTATED_VI, false)).toEqual({ kind: 'send', text: DICTATED_VI })
})
