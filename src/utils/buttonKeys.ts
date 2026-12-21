/** Activación por teclado para los controles Tamagui que usan role="button". */
export function buttonKeys(activate: () => void, disabled = false) {
  return {
    tabIndex: disabled ? -1 : 0,
    onKeyDown(event: unknown) {
      // Tamagui expone el tipo nativo, pero la web recibe un evento de teclado.
      const keyboard = event as KeyboardEvent
      if (disabled || (keyboard.key !== 'Enter' && keyboard.key !== ' ')) return
      keyboard.preventDefault()
      if (!keyboard.repeat) activate()
    },
  }
}
