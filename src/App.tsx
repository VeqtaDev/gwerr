import { useEffect } from 'react'
import { ContextMenu, WriteDialog } from '@/components/gwerr/ContextMenu'
import { GlassToaster } from '@/components/liquid-glass/glass-toast'
import { engine, native, onTransport } from '@/lib/engine'
import { guard } from '@/lib/guard'
import { fail } from '@/lib/say'
import { pressKey, releaseAll, releaseKey, shiftOctave, toggleTyping } from '@/lib/typing'
import { exportQuietly, loadSounds, openProject, panic, togglePlay, toStart } from '@/project/actions'
import * as ed from '@/project/editing'
import { arpeggiate, chop, glue, humanize, legato, quantize, rotate, strum, transpose } from '@/project/notes'
import { startPlugins } from '@/project/plugins'
import { listFonts } from '@/project/fonts'
import { connect, get, redo, resend, set, undo, useStore } from '@/project/store'
import { useTask } from '@/project/tasks'
import { Arrangement, TOOLBAR } from '@/views/Arrangement'
import { QuestionDialog, RenameDialog } from '@/views/Dialogs'
import { Editor } from '@/views/Editor'
import { Home } from '@/views/Home'
import { Inspector } from '@/views/Inspector'
import { Library } from '@/views/Library'
import { Live } from '@/views/Live'
import { PluginPanel, PluginPicker } from '@/views/Plugins'
import { SignInDialog } from '@/views/Publish'
import { Settings } from '@/views/Settings'
import { Shortcuts } from '@/views/Shortcuts'
import { COMMANDS, Toolbar, WindowFrame } from '@/views/Toolbar'
import { ctrl, letter, macApp, system } from '@/lib/mac'

const LIBRARY = 236
const INSPECTOR = 272
const EDGE = 8

function shortcut(e: KeyboardEvent): (() => void) | undefined {
  const key = letter(e)
  const screen = get().screen
  if (system(e)) return
  // Hors du studio, seuls restent ouvrir, créer, et lire en direct.
  if (screen !== 'studio') return ctrl(e) && key === 'o' ? COMMANDS.open : ctrl(e) && key === 'n' ? COMMANDS.new : screen === 'live' && key === ' ' ? togglePlay : undefined
  // AltGr compte comme Ctrl + Alt : il sert à écrire, pas à commander.
  if (ctrl(e) && e.altKey) return
  const digit = /^Digit([1-9])$/.exec(e.code)?.[1]
  // Le piano roll et le séquenceur prennent pour eux copier, coller, dupliquer.
  const notes = !!(e.target as HTMLElement).closest('[data-roll]')
  if (ctrl(e)) {
    if (digit) return () => ed.toggleTrack(Number(digit) - 1, 'solo')
    if (e.shiftKey) return { s: COMMANDS.saveAs, z: redo, arrowleft: () => ed.applyTool(rotate(-1)), arrowright: () => ed.applyTool(rotate(1)) }[key]
    return {
      s: COMMANDS.save, z: undo, y: redo, n: COMMANDS.new, o: COMMANDS.open, i: COMMANDS.import, e: COMMANDS.split, t: toggleTyping, r: exportQuietly, m: COMMANDS.metronome, h: panic,
      d: () => ed.duplicate(notes), b: () => ed.duplicate(notes), c: () => ed.copyAloud(notes), x: () => ed.cut(notes), v: () => ed.paste(), a: () => ed.selectAll(notes),
      q: () => ed.applyTool(quantize), l: () => ed.applyTool(legato), g: () => ed.applyTool(glue), u: () => ed.applyTool(chop),
      arrowup: () => ed.applyTool(transpose(12)), arrowdown: () => ed.applyTool(transpose(-12)), pageup: () => shiftOctave(1), pagedown: () => shiftOctave(-1),
    }[key]
  }
  if (e.altKey) return { c: COMMANDS.duplicateTrack, m: ed.muteClips, r: () => ed.applyTool(humanize), v: COMMANDS.ghosts, a: () => ed.applyTool(arpeggiate('up')), s: () => ed.applyTool(strum), g: ed.toggleSlide, t: () => ed.addMarker(), arrowleft: () => ed.jumpMarker(-1), arrowright: () => ed.jumpMarker(1), arrowup: () => ed.moveTrack(-1), arrowdown: () => ed.moveTrack(1) }[key]
  if (digit && !e.shiftKey) return () => ed.toggleTrack(Number(digit) - 1, 'mute')
  return {
    ' ': togglePlay, home: toStart, c: COMMANDS.loop, k: COMMANDS.metronome, r: COMMANDS.record, l: ed.toggleOnly, t: () => ed.tapTempo(), m: () => ed.toggleTrack(null, 'mute'), s: () => ed.toggleTrack(null, 'solo'),
    y: COMMANDS.library, f8: COMMANDS.library, i: COMMANDS.inspector, e: COMMANDS.editor, f6: COMMANDS.editor, f7: COMMANDS.editor, x: COMMANDS.mixer, f9: COMMANDS.mixer, f1: COMMANDS.help, '?': COMMANDS.help,
    z: COMMANDS.fit, pageup: () => COMMANDS.zoom(1.4), pagedown: () => COMMANDS.zoom(1 / 1.4), arrowleft: () => ed.jumpBars(-1), arrowright: () => ed.jumpBars(1), arrowup: () => ed.stepTrack(-1), arrowdown: () => ed.stepTrack(1),
    escape: ed.deselect, delete: notes ? ed.removeNotes : ed.removeClips, backspace: notes ? ed.removeNotes : ed.removeClips, f2: COMMANDS.rename, a: COMMANDS.curves,
  }[key]
}
/** Ce qu'on peut garder enfoncé. */
const HELD = /^(Arrow|Page)|^[zy]$/i

function Studio() {
  const { library, inspector, editor, editorHeight } = useStore()
  const left = library ? LIBRARY + EDGE * 2 : EDGE
  const right = inspector ? INSPECTOR + EDGE * 2 : 0
  const bottom = editor ? editorHeight : 0
  return (
    <>
      <Arrangement left={left} right={right} bottom={bottom} />
      {editor && <div className="absolute bottom-0 z-10" style={{ left: library ? left - EDGE : 0, right: inspector ? right - EDGE : 0, height: editorHeight }}><Editor /></div>}
      {library && <div className="absolute z-20" style={{ left: EDGE, width: LIBRARY, top: TOOLBAR, bottom: EDGE }}><Library /></div>}
      {inspector && <div className="absolute z-20" style={{ right: EDGE, width: INSPECTOR, top: TOOLBAR, bottom: EDGE }}><Inspector /></div>}
      <Toolbar />
    </>
  )
}

export function App() {
  const screen = useStore((s) => s.screen)
  const waiting = useTask((s) => !!s.task?.blocking)
  useEffect(() => {
    const stop = onTransport((t) => set(t))
    void (async () => {
      try {
        const sounds = await engine.library()
        set((s) => ({ sounds: { ...s.sounds, ...Object.fromEntries(sounds.map((x) => [x.id, x])) } }))
        await engine.watch()
        await listFonts()
        connect()
        resend()
        startPlugins()
        await loadSounds()
        const open = async () => {
          const file = await engine.launchFile()
          if (file) await openProject(file)
        }
        await open()
        engine.onAsked(() => void open())
        // Demandé pendant l'ouverture du premier.
        void open()
      } catch (e) {
        fail('Le moteur audio n’a pas démarré', e, { label: 'Recharger', run: () => location.reload() }, 'son')
      }
    })()
    const keys = (e: KeyboardEvent) => {
      // Un menu ou un dialogue ouvert garde ses touches ; Espace reste au bouton qu'on vient de choisir au clavier.
      const at = e.target as HTMLElement
      if (useTask.getState().task?.blocking) return void e.preventDefault()
      if (e.defaultPrevented || at.closest('input:not([type=range]), textarea, [role=menu], [role=dialog], [role=alertdialog]')) return
      // Un réglage tourne aux flèches.
      if (/^(Arrow|Page|Home|End)/.test(e.key) && at.closest('input, [role=slider], [role=radiogroup], [role=separator], [role=tablist]')) return
      if (get().screen === 'studio' && pressKey(e)) return e.preventDefault()
      if (e.key === ' ' && at.matches('button:focus-visible')) return
      const run = shortcut(e)
      if (!run) return
      e.preventDefault()
      if (!e.repeat || HELD.test(e.key)) run()
    }
    const lift = (e: KeyboardEvent) => releaseKey(e.code)
    window.addEventListener('keydown', keys)
    window.addEventListener('keyup', lift)
    window.addEventListener('blur', releaseAll)
    return () => { stop(); window.removeEventListener('keydown', keys); window.removeEventListener('keyup', lift); window.removeEventListener('blur', releaseAll) }
  }, [])
  // Après les raccourcis : la garde n'arrête que les touches dont Gwerr n'a rien fait.
  useEffect(guard, [])

  return (
    <main className="relative h-full overflow-hidden">
      {/* Pendant qu'un projet s'ouvre, rien d'autre ne répond : un clic de trop ne casse rien. */}
      <div inert={waiting} aria-busy={waiting} className={`h-full transition-opacity delay-200 duration-200 ${waiting ? 'opacity-60' : ''}`}>
        {screen === 'home' ? <Home /> : screen === 'live' ? <Live /> : <Studio />}
      </div>
      <Settings />
      <Shortcuts />
      <RenameDialog />
      <QuestionDialog />
      <PluginPicker />
      <PluginPanel />
      <WriteDialog />
      <ContextMenu />
      <SignInDialog />
      {/* `gather` ferait pencher toute la page à chaque message : trop pour un outil où l’on travaille (HIG, Motion). */}
      <GlassToaster side="bottom" align="center" gather={false} title="Notifications" labels={{ less: 'Réduire', clear: 'Tout effacer' }} />
      {native && !macApp && <WindowFrame />}
    </main>
  )
}
