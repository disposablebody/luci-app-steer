/* Где живёт панель: во вкладке LuCI или в отдельной мобильной странице /mobile/ (PWA).
 * В PWA своя шапка и боковая панель вместо нижних вкладок и выход из сессии. */
/** home — панель роутера в домашней сети (только в приложении удалённого доступа). */
export type Pwa = {
  logout: () => void; home?: string
  /** Push-уведомления этого устройства (только в приложении удалённого доступа). */
  push?: { on: () => Promise<boolean>; toggle: (on: boolean) => Promise<boolean> }
}
let pwa: Pwa | null = null
export const setPwa = (p: Pwa | null) => { pwa = p }
export const getPwa = () => pwa
