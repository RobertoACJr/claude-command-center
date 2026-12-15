/** Reiniciar o app: se tem coisa rodando, lista e pergunta antes */
export async function restartWithCheck(): Promise<void> {
  const busy = await window.api.appBusy().catch(() => [] as string[])
  if (busy.length && !window.confirm(`Tem coisa rodando. Reiniciar o Hélice interrompe tudo isto:\n\n${busy.map((b) => `• ${b}`).join('\n')}\n\nReiniciar mesmo assim?`)) return
  await window.api.restartApp()
}

/** Instalar a atualização (fecha o app): mesma conferência */
export async function installWithCheck(): Promise<void> {
  const busy = await window.api.appBusy().catch(() => [] as string[])
  if (busy.length && !window.confirm(`Tem coisa rodando. Instalar agora fecha o Hélice e interrompe:\n\n${busy.map((b) => `• ${b}`).join('\n')}\n\nInstalar mesmo assim?`)) return
  await window.api.installUpdate()
}
