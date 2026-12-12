import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Text, YStack } from 'tamagui'

import { BorderedChip } from '@/components/ui/BorderedStack'
import { Button } from '@/components/ui/Button'
import { AppIcon } from '@/components/ui/Icon'
import { Modal } from '@/components/ui/Modal'

type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onaudiostart: (() => void) | null
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}

const recognitionErrors: Record<string, string> = {
  'not-allowed': 'El navegador no permitió iniciar el dictado. Revisa el permiso del micrófono.',
  'service-not-allowed': 'El servicio de reconocimiento de voz no está disponible en este dispositivo.',
  'audio-capture': 'No se pudo acceder al micrófono.',
  'no-speech': 'No se detectó voz.',
  'network': 'El navegador no pudo conectarse al servicio de reconocimiento.',
  'language-not-supported': 'El navegador no admite el dictado en español de México.',
}
const START_TIMEOUT_MS = 12_000
const FIRST_RESULT_TIMEOUT_MS = 10_000
const STOP_TIMEOUT_MS = 3_000
const DICTATION_LANGUAGE = 'es-MX'

function playDictationTone(audio: AudioContext | null, frequency: number, onEnded?: () => void) {
  if (audio?.state !== 'running') return false
  const oscillator = audio.createOscillator()
  const volume = audio.createGain()
  const start = audio.currentTime
  const end = start + 0.12
  oscillator.frequency.setValueAtTime(frequency, start)
  volume.gain.setValueAtTime(0, start)
  volume.gain.linearRampToValueAtTime(0.09, start + 0.02)
  volume.gain.linearRampToValueAtTime(0, end)
  oscillator.connect(volume).connect(audio.destination)
  oscillator.onended = () => {
    oscillator.disconnect()
    volume.disconnect()
    onEnded?.()
  }
  oscillator.start(start)
  oscillator.stop(end)
  return true
}

export function MovementDictation({ disabled, onInterpret }: {
  disabled: boolean
  onInterpret: (text: string, signal: AbortSignal) => Promise<boolean>
}) {
  const trigger = useRef<HTMLElement>(null)
  const layout = useRef<HTMLDivElement>(null)
  const transcriptScroll = useRef<HTMLDivElement>(null)
  const cue = useRef<SpeechSynthesisUtterance | null>(null)
  const recognition = useRef<Recognition | null>(null)
  const interpretation = useRef<AbortController | null>(null)
  const audio = useRef<AudioContext | null>(null)
  const sessionTimer = useRef<number | undefined>(undefined)
  const stopRequested = useRef(false)
  const restoreFocus = useRef(false)
  const [open, setOpen] = useState(false)
  const [phase, setPhase] = useState<'starting' | 'listening' | 'stopping' | 'finished' | 'unsupported'>('starting')
  const [status, setStatus] = useState('Iniciando micrófono…')
  const [transcript, setTranscript] = useState({ text: '', unchanged: 0 })
  const [interpreting, setInterpreting] = useState(false)
  const host = open ? document.getElementById('sheet-root') : null
  const isListening = phase === 'listening'
  const canRetry = phase === 'finished' && !disabled && !interpreting

  useEffect(() => () => {
    interpretation.current?.abort()
    window.clearTimeout(sessionTimer.current)
    if (cue.current) {
      cue.current = null
      window.speechSynthesis.cancel()
    }
    const session = recognition.current
    recognition.current = null
    session?.abort()
    void audio.current?.close().catch(() => {})
    audio.current = null
  }, [])

  useLayoutEffect(() => {
    if (open || !restoreFocus.current) return
    restoreFocus.current = false
    trigger.current?.focus({ preventScroll: true })
  }, [open])

  function scrollTranscriptToEnd() {
    const scroller = transcriptScroll.current
    if (!scroller) return
    scroller.scrollTop = scroller.scrollHeight
    scroller.toggleAttribute('data-fade-top', scroller.scrollTop > 0)
  }

  useLayoutEffect(() => {
    const container = layout.current
    if (!container) return
    const textHeight = transcriptScroll.current?.firstElementChild?.getBoundingClientRect().height ?? 0
    const space = Math.min(textHeight * 0.65, container.clientHeight * 0.3)
    container.style.setProperty('--dictation-transcript-space', `${space}px`)
    scrollTranscriptToEnd()
  }, [transcript.text, phase])

  function close() {
    interpretation.current?.abort()
    interpretation.current = null
    setInterpreting(false)
    window.clearTimeout(sessionTimer.current)
    if (cue.current) {
      cue.current = null
      window.speechSynthesis.cancel()
    }
    const session = recognition.current
    recognition.current = null
    session?.abort()
    void audio.current?.close().catch(() => {})
    audio.current = null
    restoreFocus.current = true
    setOpen(false)
  }

  async function interpret() {
    if (!transcript.text || disabled || phase !== 'finished' || interpretation.current) return
    const request = new AbortController()
    interpretation.current = request
    setInterpreting(true)
    try {
      const applied = await onInterpret(transcript.text, request.signal)
      if (request.signal.aborted) return
      if (applied) close()
      else setStatus('No se identificaron datos nuevos. Puedes volver a dictar o completar el formulario.')
    } catch {
      if (!request.signal.aborted) setStatus('No se pudo interpretar el dictado. Intenta de nuevo.')
    } finally {
      if (interpretation.current === request) {
        interpretation.current = null
        setInterpreting(false)
      }
    }
  }

  function start() {
    if (cue.current || recognition.current || disabled) return
    const focused = document.activeElement
    if (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) focused.blur()
    setOpen(true)
    setTranscript({ text: '', unchanged: 0 })
    setPhase('starting')
    setStatus('Preparando el aviso de voz…')

    const { SpeechRecognition, webkitSpeechRecognition } = window as SpeechWindow
    const Recognizer = SpeechRecognition ?? webkitSpeechRecognition
    if (!Recognizer) {
      setPhase('unsupported')
      setStatus('Este navegador no admite el reconocimiento de voz.')
      return
    }
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setPhase('unsupported')
      setStatus('Este navegador no puede reproducir el aviso de voz.')
      return
    }

    try {
      audio.current ??= new AudioContext()
      if (audio.current.state !== 'running') void audio.current.resume().catch(() => {})
    } catch {
      // El dictado puede iniciar aunque el navegador no permita reproducir el tono.
    }

    const utterance = new SpeechSynthesisUtterance('Adelante')
    cue.current = utterance
    utterance.lang = DICTATION_LANGUAGE
    const finishCue = () => {
      if (cue.current !== utterance) return false
      cue.current = null
      window.clearTimeout(sessionTimer.current)
      return true
    }
    const failCue = () => {
      if (!finishCue()) return
      setPhase('finished')
      setStatus('No se pudo reproducir el aviso de voz.')
    }
    utterance.onend = () => {
      if (cue.current !== utterance) return
      const listen = () => {
        if (finishCue()) startRecognition(Recognizer)
      }
      window.clearTimeout(sessionTimer.current)
      if (playDictationTone(audio.current, 780, listen)) {
        // Si el navegador interrumpe el tono, iniciamos de todos modos.
        sessionTimer.current = window.setTimeout(listen, 300)
      } else listen()
    }
    utterance.onerror = failCue
    sessionTimer.current = window.setTimeout(() => {
      failCue()
      window.speechSynthesis.cancel()
    }, START_TIMEOUT_MS)
    try {
      window.speechSynthesis.speak(utterance)
    } catch {
      failCue()
    }
  }

  function startRecognition(Recognizer: new () => Recognition) {
    stopRequested.current = false
    setStatus('Iniciando micrófono…')
    try {
      const session = new Recognizer()
      recognition.current = session
      session.lang = DICTATION_LANGUAGE
      session.continuous = false
      session.interimResults = true
      let started = false
      let receivedText = false
      const markListening = () => {
        if (recognition.current !== session || started || stopRequested.current) return
        started = true
        window.clearTimeout(sessionTimer.current)
        setPhase('listening')
        setStatus('Escuchando…')
        sessionTimer.current = window.setTimeout(() => {
          if (recognition.current !== session) return
          recognition.current = null
          session.abort()
          setPhase('finished')
          setStatus('El micrófono inició, pero el navegador no devolvió texto.')
        }, FIRST_RESULT_TIMEOUT_MS)
      }
      session.onstart = markListening
      session.onaudiostart = markListening
      session.onresult = ({ results }) => {
        if (recognition.current !== session) return
        markListening()
        const text = Array.from(results, result => result[0]?.transcript.trim() ?? '').join(' ').trim()
        if (!text) return
        receivedText = true
        if (!stopRequested.current) window.clearTimeout(sessionTimer.current)
        setTranscript(previous => {
          if (text === previous.text) return previous
          let unchanged = 0
          while (unchanged < text.length && text[unchanged] === previous.text[unchanged]) unchanged++
          return { text, unchanged }
        })
      }
      session.onerror = ({ error }) => {
        if (recognition.current !== session) return
        if (stopRequested.current && error === 'aborted') return
        window.clearTimeout(sessionTimer.current)
        recognition.current = null
        setPhase('finished')
        setStatus(recognitionErrors[error] ?? 'El navegador detuvo el reconocimiento de voz.')
      }
      session.onend = () => {
        if (recognition.current !== session) return
        window.clearTimeout(sessionTimer.current)
        recognition.current = null
        setPhase('finished')
        setStatus(stopRequested.current ? 'Dictado detenido.' : receivedText ? 'Dictado finalizado.' : 'El navegador terminó el dictado sin devolver texto.')
        if (started) playDictationTone(audio.current, 520)
      }
      sessionTimer.current = window.setTimeout(() => {
        if (recognition.current !== session) return
        recognition.current = null
        session.abort()
        setPhase('finished')
        setStatus('El navegador no confirmó el inicio del micrófono. Revisa el permiso del sitio y vuelve a intentar.')
      }, START_TIMEOUT_MS)
      session.start()
    } catch {
      window.clearTimeout(sessionTimer.current)
      recognition.current = null
      setPhase('finished')
      setStatus('No se pudo iniciar el reconocimiento de voz.')
    }
  }

  function stop() {
    const session = recognition.current
    if (!session || stopRequested.current) return
    stopRequested.current = true
    window.clearTimeout(sessionTimer.current)
    setPhase('stopping')
    setStatus('Finalizando dictado…')

    const finishWithoutConfirmation = () => {
      if (recognition.current !== session) return
      window.clearTimeout(sessionTimer.current)
      recognition.current = null
      session.abort()
      setPhase('finished')
      setStatus('Dictado detenido.')
    }

    sessionTimer.current = window.setTimeout(finishWithoutConfirmation, STOP_TIMEOUT_MS)
    try {
      session.stop()
    } catch {
      finishWithoutConfirmation()
    }
  }

  return <>
    <BorderedChip ref={node => { trigger.current = node instanceof HTMLElement ? node : null }}
      size="sm" paddingHorizontal="$sm" borderColor="$primary" role="button" aria-label="Dictar movimiento"
      aria-haspopup="dialog" aria-expanded={open} aria-disabled={disabled} tabIndex={disabled ? -1 : 0}
      opacity={disabled ? 0.48 : 1} cursor={disabled ? 'not-allowed' : 'pointer'}
      hoverStyle={disabled ? undefined : { backgroundColor: '$surfaceHover' }} onPress={start}
      onKeyDown={event => {
        const key = (event as unknown as KeyboardEvent).key
        if (key === 'Enter' || key === ' ') {
          event.preventDefault()
          start()
        }
      }}>
      <Text color="$primary" display="flex"><AppIcon name="mic-outline" size={16} /></Text>
      <Text color="$primary" fontSize={13} fontWeight="700">Dictar movimiento</Text>
    </BorderedChip>
    {host && createPortal(
      <Modal open centered hideTitle className="movement-dictation" onClose={close} title="Dictar movimiento"
        initialFocus='[aria-label="Cerrar"]' width={320}>
        <div className="dictation-layout" ref={layout} data-has-transcript={transcript.text ? '' : undefined}
          data-finished={phase === 'finished' ? '' : undefined}
          onTransitionEnd={event => {
            if (event.target === event.currentTarget && event.propertyName === 'grid-template-rows') scrollTranscriptToEnd()
          }}>
          <YStack className="dictation-heading" gap="$sm" alignItems="center">
            <button type="button" className="dictation-microphone" data-listening={isListening ? '' : undefined}
              aria-label={isListening ? 'Detener dictado' : 'Volver a dictar'}
              disabled={!isListening && !canRetry} onClick={isListening ? stop : start}>
              <AppIcon name={phase === 'finished' ? 'refresh' : 'mic-outline'} size={30} color="currentColor" />
            </button>
            <Text color="$textSecondary" textAlign="center" role="status" flexShrink={0}>{status}</Text>
          </YStack>
          <YStack className="dictation-content" gap="$sm" alignItems="center" minHeight={0}>
            {transcript.text && (
              <div className="dictation-transcript" ref={transcriptScroll} role="region" aria-label="Transcripción" tabIndex={0}
                onScroll={event => event.currentTarget.toggleAttribute('data-fade-top', event.currentTarget.scrollTop > 0)}>
                <Text color="$text" textAlign="center">
                  {isListening && transcript.unchanged < transcript.text.length ? <>
                    {transcript.text.slice(0, transcript.unchanged)}
                    <span className="dictation-transcript-new" key={transcript.text}>
                      {transcript.text.slice(transcript.unchanged)}
                    </span>
                  </> : transcript.text}
                </Text>
              </div>
            )}
          </YStack>
          <div className="dictation-interpret" aria-hidden={phase !== 'finished'}>
            <Button title="Interpretar" disabled={!transcript.text || disabled || phase !== 'finished'}
              loading={interpreting} onPress={() => void interpret()} />
          </div>
        </div>
      </Modal>,
      host,
    )}
  </>
}
