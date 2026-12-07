import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { afterEach, expect, test, vi } from 'vitest'
import App from '../src/App'
import { bridge } from '../src/dev/mock'
import { setBridge, type Obj, type Spec } from '../src/rpc'
import { getStore } from '../src/store'
import { configError } from '../src/recheckConfig'
import { routeOf, setRoute, syncGenerated } from '../src/route'

afterEach(() => { cleanup(); sessionStorage.clear() })
const button = (name: string) => screen.getByRole('button', {name}) as HTMLButtonElement
async function open(overrides: typeof bridge = {}) {
  const apply = vi.fn(async () => ({ok:true})), forget = vi.fn(async () => ({ok:true})), set = vi.fn()
  setBridge({...bridge, apply, recheck_forget:forget, recheck_set:set, ...overrides})
  sessionStorage.setItem('steer-ui:section','recheck'); render(<App />)
  await screen.findByRole('heading', {name:'ReCheck beta'})
  return {apply, forget, set}
}
async function unconnected() {
  const state = await bridge.state() as {spec:Spec}; const spec = structuredClone(state.spec)
  delete spec.outputs!.adaptive; spec.outputs!.recheck = {kind:'direct'}
  return open({state:async () => ({...state,spec}), recheck_status:async () => ({ok:true,mode:'plugin',outputs:{}})})
}

test.each([false,true])('Подключение без перехвата до явного выбора: весь остаток = %s', async all => {
  const {apply} = await unconnected()
  await screen.findByText('ReCheck установлен, но не подключён'); const rules = structuredClone(getStore().draft!.rules!)
  await waitFor(() => expect(button('Подключить').disabled).toBe(false)); fireEvent.click(button('Подключить'))
  expect(getStore().draft?.outputs?.recheck2).toEqual({kind:'recheck',on_fail:'direct'})
  expect(getStore().draft!.rules).toEqual(rules)
  fireEvent.click(button(all ? 'Весь остальной прямой трафик' : 'Выбрать сервисы'))
  expect(getStore().draft!.rules!.slice(0,-1)).toEqual(rules)
  expect(getStore().draft!.rules!.at(-1)).toEqual({name:'Под DPI через ReCheck',out:'recheck2',to:all ? ['all'] : []})
  await screen.findByRole('heading',{name:`Правило ${rules.length+1} из ${rules.length+1}`})
  expect(screen.getByRole('radio',{name:/Напрямую/}).getAttribute('aria-checked')).toBe('true')
  expect(screen.getByRole('switch',{name:'Обходить DPI через ReCheck'}).getAttribute('aria-checked')).toBe('true')
  fireEvent.click(screen.getByRole('radio',{name:/Самый быстрый/}))
  expect(screen.queryByRole('checkbox',{name:/recheck2/})).toBeNull()
  expect(apply).not.toHaveBeenCalled()
  if (!all) {
    fireEvent.click(button('Сохранить и применить')); expect(apply).not.toHaveBeenCalled(); await screen.findByText(/Выберите сервисы в правиле/)
  }
})

test('Карточка, счётчики и настройки; очистка адресуется одному выходу', async () => {
  const {apply,forget,set} = await open(); await screen.findByText('Сейчас'); await screen.findAllByText('Обход подтверждён'); await screen.findByText('Соединяется, передача не проверена'); await screen.findByText(/№107/); await screen.findByText(/Нет ресурса для проверки передачи/)
  const strict = screen.getByRole('switch',{name:'Строгий режим'}); await waitFor(() => expect(strict.hasAttribute('disabled')).toBe(false))
  fireEvent.click(strict); fireEvent.input(screen.getByPlaceholderText('автоматически'),{target:{value:'eth1.2'}})
  expect(getStore().draft!.outputs!.adaptive).toMatchObject({strict:true,interface:'eth1.2'})
  expect(set).not.toHaveBeenCalled(); expect(apply).not.toHaveBeenCalled()
  fireEvent.click(button('Забыть')); fireEvent.click(button('Отмена')); expect(forget).not.toHaveBeenCalled()
  fireEvent.click(button('Забыть')); fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Забыть'}))
  await waitFor(() => expect(forget).toHaveBeenCalledWith({output:'adaptive'}))
  fireEvent.click(button('Сохранить и применить')); await waitFor(() => expect(apply).toHaveBeenCalledOnce())
})

test('Пресеты фонового подбора и частота подбора в спеке', async () => {
  await open(); await screen.findByText('Пресеты'); await screen.findByText('подбор ждёт следующего круга')
  expect((await screen.findAllByText('fake-md5+split')).length).toBe(2); await screen.findByText('yv08-hostfake-ts'); await screen.findByText('Хостинги и CDN'); await screen.findByText('обход не нужен'); await screen.findByText('ни один рецепт не помог')
  // Контроль (напрямую) и недоступные ничем — отдельно от счёта рецепта.
  expect(screen.getByText(/обход открыл 11 из 12 · напрямую 5 · не открываются ничем 1/)).toBeTruthy()
  expect(screen.getByText(/обход открыл 28 из 30 · не открываются ничем 2/)).toBeTruthy()
  const off = button('Нет'); await waitFor(() => expect(off.disabled).toBe(false))
  fireEvent.click(off); expect(getStore().draft!.outputs!.adaptive['preset-hours']).toBe(0)
  fireEvent.click(button('Раз в 6 ч')); expect('preset-hours' in getStore().draft!.outputs!.adaptive).toBe(false)
})

test('Старое ядро: точка для up:false, недоступные счётчики не нулевые, запись закрыта',async () => {
  await open({recheck_status:async () => ({ok:true,mode:'plugin',outputs:{adaptive:{up:false,ready:false,epoch:0}}}),write_access:async () => ({access:false})})
  await screen.findByText('не работает'); expect(screen.queryByText('первых пакетов проверено')).toBeNull()
  expect(within(screen.getAllByRole('navigation')[0]).getByLabelText('ReCheck не работает')).toBeTruthy()
  expect(screen.queryByRole('button',{name:'Забыть'})).toBeNull(); expect(screen.getByRole('switch',{name:'Строгий режим'}).hasAttribute('disabled')).toBe(true)
})

test('Авто пересчитывает членов без ReCheck; быстрый режим его не принимает', () => {
  const d: Spec = {outputs:{adaptive:{kind:'recheck'},vpn:{kind:'tunnel'}},rules:[{out:'adaptive'}]}
  const rt = routeOf(d,'adaptive'); expect(rt).toMatchObject({mode:'direct',recheck:'adaptive'})
  expect(setRoute(d,0,{...rt,mode:'fast',members:['adaptive']},false)).toBe(''); expect(setRoute(d,0,rt,false)).toBe('adaptive'); const auto=setRoute(d,0,{...rt,mode:'auto'},false)
  expect(d.outputs![auto].members).toEqual(['vpn']); d.outputs!.second={kind:'recheck'}; syncGenerated(d); expect(d.outputs![auto].members).toEqual(['vpn'])
})

test('Границы параметров выхода и проверка ресурсов', () => {
  const invalid: Obj[] = [{'queue-len':0},{'queue-len':1048577},{'predict-limit':15},{'family-limit':-1},{'cache-limit':16.5},{'watch-active':true},{'probe-resource':['http://host/path']},{'probe-resource':['https://host']},{'probe-resource':['https://host/a','https://host:443/b']}]
  for (const o of invalid) expect(configError(o)).not.toBe('')
  expect(configError({'queue-len':1048576,'cache-limit':0,'predict-limit':16,'watch-active':true,'probe-resource':['https://host/a']})).toBe('')
})
