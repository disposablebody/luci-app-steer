import { render, screen, act } from '@testing-library/preact'
import { afterEach, expect, test, vi } from 'vitest'
import { TaskDock, jobTick, startTask, taskFor, tasksForTest } from '../src/ui/tasks'

afterEach(() => { vi.useRealTimers() })

test('Шаги идут по порядку, успех закрывает окно сам', async () => {
  vi.useFakeTimers()
  render(<TaskDock />)
  const h = startTask('Установка zapret2', 'Скачиваем…')
  act(() => { h.step('Скачиваем…'); h.step('Ставим unzip…'); h.output('line1\nline2') })
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Скачиваем…', 'Ставим unzip…'])
  act(() => h.done('zapret2 установлен'))
  expect(screen.getByText('zapret2 установлен')).toBeTruthy()
  act(() => { vi.advanceTimersByTime(2000) })
  expect(tasksForTest().length).toBe(0)
  expect(screen.queryByText('Установка zapret2')).toBeNull()
})

test('Ошибка остаётся на экране с выводом, закрывается вручную', () => {
  render(<TaskDock />)
  const h = taskFor('job-1', 'Обновление steer', 'Скачиваю…')
  act(() => jobTick(h, { state: 'running', log_tail: 'Скачиваю…\nСтавлю пакет…' }))
  act(() => jobTick(h, { state: 'failed', message: 'Пакетный менеджер отклонил steer-core', log_tail: 'ERROR: no space left' }))
  expect(screen.getAllByRole('alert').at(-1)!.textContent).toContain('Пакетный менеджер отклонил steer-core')
  expect(screen.getAllByText('ERROR: no space left').length).toBeGreaterThan(0)
  act(() => { screen.getAllByLabelText('Закрыть').at(-1)!.click() })
})
