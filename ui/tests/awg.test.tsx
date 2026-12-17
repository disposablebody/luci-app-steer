import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { afterEach, expect, test, vi } from 'vitest'
import App from '../src/App'
import { bridge } from '../src/dev/mock'
import { setBridge, type Spec } from '../src/rpc'
import { getStore } from '../src/store'
import { needsAwg } from '../src/ui/AwgNeed'

afterEach(() => { cleanup(); sessionStorage.clear() })

test('Модуль нужен видам awg/WARP, но не любому интерфейсу или туннелю', () => {
  expect(['awg', 'wg', 'warp', 'warpbox'].every(needsAwg)).toBe(true)
  expect(['interface', 'xsteer', 'tunnel', 'group', 'wg0', undefined].some(needsAwg)).toBe(false)
})

async function openWarp(available: boolean | null, loaded = false) {
  const state = await bridge.state() as { spec: Spec }
  const spec = structuredClone(state.spec); delete spec.outputs!.warp
  const install = vi.fn(async () => ({ ok: true, job: 'receipt' }))
  setBridge({ ...bridge, state: async () => ({ ...state, spec }), awg_install: install,
    awg_status: async () => ({ loaded, available, board: { version: '25.12.6', target: 'x86/64' }, reason: available === false ? 'Для платы нет пакета.' : undefined }),
    plugin_job: async () => ({ ok: false, state: 'failed', message: 'Не удалось загрузить модуль.' }),
  })
  sessionStorage.setItem('steer-ui:section', 'warp'); render(<App />)
  return { install, enable: await screen.findByRole('button', { name: /Быстрый, с обфускацией/ }) as HTMLButtonElement }
}

test('Первый WARP запускает установку только по нажатию; отказ задания виден', async () => {
  const { install, enable } = await openWarp(true)
  await waitFor(() => expect(enable.disabled).toBe(false))
  expect(install).not.toHaveBeenCalled(); expect(screen.getByText(/Они не подписаны OpenWrt/)).toBeTruthy()
  fireEvent.click(enable)
  // Ошибка видна дважды: на странице и в окне задания (ui/tasks.tsx).
  expect((await screen.findAllByText(/Не удалось загрузить модуль/)).length).toBeGreaterThanOrEqual(2)
  expect(install).toHaveBeenCalledTimes(1); expect(getStore().draft?.outputs?.warp?.kind).toBe('warp')
})
test('Без ассета нет установки; указаны причина и проект', async () => {
  const { install, enable } = await openWarp(false)
  await screen.findByText('Для платы нет пакета.')
  expect(enable.disabled).toBe(true); expect(screen.queryByText('Установить AmneziaWG')).toBeNull()
  expect(screen.getByRole('link', { name: 'Slava-Shchipunov/awg-openwrt' }).getAttribute('href')).toBe('https://github.com/Slava-Shchipunov/awg-openwrt'); expect(install).not.toHaveBeenCalled()
})
test('При загруженном модуле включение WARP только правит черновик', async () => {
  const { install, enable } = await openWarp(null, true)
  await waitFor(() => expect(enable.disabled).toBe(false)); fireEvent.click(enable)
  await waitFor(() => expect(getStore().draft?.outputs?.warp?.kind).toBe('warp')); expect(install).not.toHaveBeenCalled()
})
