// SPDX-License-Identifier: GPL-3.0-or-later
import { cleanup, render } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PageView } from './PageView'
import { PAGE_LAYER } from './RegionMenu'

vi.mock('../../hooks/useLessonCost', () => ({
  useLessonCost: () => ({ locked: false, left: null }),
}))

const act = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  Element.prototype.setPointerCapture = () => undefined
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100))
})
afterEach(() => {
  cleanup()
  act.IS_REACT_ACT_ENVIRONMENT = true
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const props = {
  page: 1,
  width: 100,
  aspect: 1,
  regions: [],
  lessons: {},
  progress: {},
  selected: null,
  drawing: true,
  onVisible: () => undefined,
} as unknown as ComponentProps<typeof PageView>

it('a border drawn while the page is still busy is as large as it was drawn', async () => {
  const onDraw = vi.fn()
  const { container } = render(<PageView {...props} onDraw={onDraw} />)
  const layer = container.querySelector(`[${PAGE_LAYER}]`)!
  // As in a browser: React shows a press at once, and moves only when it has the time.
  act.IS_REACT_ACT_ENVIRONMENT = false
  const send = (type: string, x: number, y: number) =>
    layer.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }))
  send('pointerdown', 4, 10)
  await Promise.resolve()
  send('pointermove', 20, 20)
  send('pointermove', 30, 30)
  send('pointerup', 30, 30)
  expect(onDraw).toHaveBeenCalledWith(1, [0.04, 0.1, 0.3, 0.3], { x: 0.3, y: 0.3 })
})
