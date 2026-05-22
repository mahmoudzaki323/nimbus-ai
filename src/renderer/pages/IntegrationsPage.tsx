import { IntegrationsSettings } from '@/renderer/components/settings'

export function IntegrationsPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight text-foreground/90">Integrations</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Connect AI agents to your Nimbus workflow memory
        </p>
      </div>

      <IntegrationsSettings />
    </div>
  )
}
