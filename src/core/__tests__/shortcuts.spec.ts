import { describe, expect, it } from 'vitest'
import { isTextEntry, SHORTCUTS, shortcutFor, type KeyEventLike } from '@/core/shortcuts'

function keyEvent(overrides: Partial<KeyEventLike> & { key: string }): KeyEventLike {
  return { ctrlKey: false, metaKey: false, altKey: false, isComposing: false, ...overrides }
}

describe('shortcutFor', () => {
  it.each([
    ['/', 'focusSearch'],
    ['n', 'nextResult'],
    ['N', 'previousResult'],
    ['e', 'nextError'],
    ['E', 'previousError'],
    ['G', 'latest'],
    ['End', 'latest'],
    ['?', 'help'],
    ['Escape', 'escape'],
  ])('maps %s to %s', (key, action) => {
    expect(shortcutFor(keyEvent({ key }))?.action).toBe(action)
  })

  it('does not bind any key to two actions', () => {
    const keys = SHORTCUTS.flatMap((shortcut) => shortcut.keys)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('ignores keys without a shortcut, including the keys that scroll up', () => {
    expect(shortcutFor(keyEvent({ key: 'a' }))).toBeNull()
    expect(shortcutFor(keyEvent({ key: 'Home' }))).toBeNull()
    expect(shortcutFor(keyEvent({ key: 'PageUp' }))).toBeNull()
  })

  it('leaves browser and system combinations alone', () => {
    expect(shortcutFor(keyEvent({ key: 'e', ctrlKey: true }))).toBeNull()
    expect(shortcutFor(keyEvent({ key: 'n', metaKey: true }))).toBeNull()
    expect(shortcutFor(keyEvent({ key: '/', altKey: true }))).toBeNull()
  })

  it('ignores keys while an input method is composing', () => {
    expect(shortcutFor(keyEvent({ key: 'n', isComposing: true }))).toBeNull()
  })
})

describe('isTextEntry', () => {
  it('is true for form fields', () => {
    expect(isTextEntry(document.createElement('input'))).toBe(true)
    expect(isTextEntry(document.createElement('textarea'))).toBe(true)
    expect(isTextEntry(document.createElement('select'))).toBe(true)
  })

  it('is true inside a contenteditable area', () => {
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    const child = document.createElement('span')
    editable.append(child)
    expect(isTextEntry(child)).toBe(true)
  })

  it('is false for buttons, the page itself, and no element', () => {
    expect(isTextEntry(document.createElement('button'))).toBe(false)
    expect(isTextEntry(document.body)).toBe(false)
    expect(isTextEntry(null)).toBe(false)
  })

  it('is false when contenteditable is turned off', () => {
    const div = document.createElement('div')
    div.setAttribute('contenteditable', 'false')
    expect(isTextEntry(div)).toBe(false)
  })
})
