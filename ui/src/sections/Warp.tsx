import { useState } from 'preact/hooks'
import { AwgNotice, useAwg } from '../ui/AwgNeed'
import { Page } from '../ui/kit'
import { WarpZm } from './WarpZm'
import { WarpGen } from './WarpGen'

export default function Warp() {
  const awg = useAwg()
  const [bestEndpoint, setBestEndpoint] = useState<string | undefined>()
  const [pickedEndpoint, setPickedEndpoint] = useState<string | undefined>()
  return (
    <Page title="WARP" sub="Бесплатный VPN Cloudflare. Роутер сам регистрирует устройства, подбирает быстрые точки, чинит упавшие и собирает конфиги.">
      <AwgNotice awg={awg} />
      <WarpZm onBestEndpoint={setBestEndpoint} onPickEndpoint={setPickedEndpoint} />
      <WarpGen bestEndpoint={bestEndpoint} pickedEndpoint={pickedEndpoint} />
    </Page>
  )
}
