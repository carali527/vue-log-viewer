import { describe, expect, it } from 'vitest'
import { FollowState, INPUT_WINDOW_MS } from '../followState'

describe('FollowState', () => {
  it('starts out following', () => {
    expect(new FollowState().following).toBe(true)
  })

  it('pauses when the user scrolls up away from the bottom', () => {
    const state = new FollowState()
    state.scrolled(0, 1000, true)
    state.userInput(100)
    expect(state.scrolled(110, 900, false)).toBe(true)
    expect(state.following).toBe(false)
  })

  it('does not pause just because the view is not at the bottom', () => {
    const state = new FollowState()
    state.scrolled(0, 1000, true)
    // New rows grew below; the position did not move.
    state.scrolled(50, 1000, false)
    expect(state.following).toBe(true)
  })

  it('does not pause when the position moves up without user input', () => {
    const state = new FollowState()
    state.scrolled(0, 1000, true)
    state.scrolled(50, 997, false)
    expect(state.following).toBe(true)
  })

  it('ignores input older than the input window', () => {
    const state = new FollowState()
    state.scrolled(0, 1000, true)
    state.userInput(0)
    state.scrolled(INPUT_WINDOW_MS + 1, 900, false)
    expect(state.following).toBe(true)
  })

  it('does not pause when the user scrolls down', () => {
    const state = new FollowState()
    state.scrolled(0, 1000, false)
    state.userInput(10)
    state.scrolled(20, 1100, false)
    expect(state.following).toBe(true)
  })

  it('resumes when the view reaches the bottom', () => {
    const state = new FollowState()
    state.scrolled(0, 1000, true)
    state.userInput(10)
    state.scrolled(20, 500, false)
    expect(state.scrolled(30, 2000, true)).toBe(true)
    expect(state.following).toBe(true)
  })

  it('clears the input window on resume', () => {
    const state = new FollowState()
    state.scrolled(0, 1000, true)
    state.userInput(10)
    state.scrolled(20, 500, false)
    state.resume()
    state.scrolled(30, 2000, true)
    // A small adjustment right after resuming, still within 500 ms of the wheel.
    state.scrolled(40, 1997, false)
    expect(state.following).toBe(true)
  })

  it('stays paused after the program pauses, even when the view reaches the bottom', () => {
    const state = new FollowState()
    state.scrolled(0, 1000, true)
    state.pause()
    // 目標靠近結尾時位置會被夾到底部；這不是使用者回到底部，不能恢復跟隨。
    expect(state.scrolled(10, 2000, true)).toBe(false)
    expect(state.following).toBe(false)
  })

  it('resumes at the bottom after a user scroll that follows a program pause', () => {
    const state = new FollowState()
    state.scrolled(0, 1000, true)
    state.pause()
    state.userInput(10, false)
    expect(state.scrolled(20, 2000, true)).toBe(true)
    expect(state.following).toBe(true)
  })

  it('measures the next move from a position the app set itself', () => {
    const state = new FollowState()
    state.scrolled(0, 3000, false)
    state.userInput(10)
    state.setScrollTop(1000)
    // From 1000 to 1000 is not a move up.
    state.scrolled(20, 1000, false)
    expect(state.following).toBe(true)
  })
})
