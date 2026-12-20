import { AwgNotice, useAwg } from '../ui/AwgNeed'
import { Page } from '../ui/kit'
import { WarpZm } from './WarpZm'

export default function Warp() {
  const awg = useAwg()
  return (
    <Page title="WARP" sub="Бесплатный VPN Cloudflare. Роутер сам регистрирует устройства, подбирает быстрые точки и чинит упавшие.">
      <AwgNotice awg={awg} />
      <WarpZm />
    </Page>
  )
}
