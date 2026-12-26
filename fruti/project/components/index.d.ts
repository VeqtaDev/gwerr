// Types de la bibliothèque Fruti. Chaque composant est un élément HTML.
interface GlassProps {
  depth?: number;
  frost?: number;
  iridescence?: number;
  clear?: boolean;
}
interface LensProps {
  size?: number;
  zoom?: number;
  iridescence?: number;
  x?: number;
  y?: number;
  label?: string;
  wander?: boolean;
}
interface ButtonProps {
  label?: string;
  icon?: string;
  variant?: string;
  size?: string;
  loading?: boolean;
  disabled?: boolean;
}
interface IconButtonProps {
  icon?: string;
  label?: string;
  variant?: string;
  size?: string;
  disabled?: boolean;
  badge?: string;
}
interface ToggleProps {
  label?: string;
  name?: string;
  icon?: string;
  on?: boolean;
  tone?: string;
}
interface SegmentedProps {
  options?: string[];
  value?: number;
  label?: string;
}
interface SplitButtonProps {
  label?: string;
  icon?: string;
  items?: any[];
}
interface FavoriteProps {
  on?: boolean;
  label?: string;
}
interface KnobProps {
  value?: number;
  min?: number;
  max?: number;
  step?: number;
  reset?: number;
  label?: string;
  unit?: string;
  decimals?: number;
  bipolar?: boolean;
  size?: number;
  mod?: number;
  color?: string;
  disabled?: boolean;
}
interface FaderProps {
  value?: number;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
  scale?: boolean;
  height?: number;
}
interface SliderProps {
  value?: number;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
  unit?: string;
  decimals?: number;
  bipolar?: boolean;
  color?: string;
}
interface RangeProps {
  from?: number;
  to?: number;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
  unit?: string;
}
interface XYPadProps {
  x?: number;
  y?: number;
  labelX?: string;
  labelY?: string;
}
interface NumberDragProps {
  value?: number;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
  unit?: string;
  decimals?: number;
}
interface SwitchProps {
  on?: boolean;
  label?: string;
  disabled?: boolean;
}
interface CheckboxProps {
  checked?: boolean;
  mixed?: boolean;
  label?: string;
}
interface RadioProps {
  options?: string[];
  value?: number;
  label?: string;
}
interface FieldProps {
  value?: string;
  label?: string;
  hint?: string;
  error?: string;
  icon?: string;
  type?: string;
  disabled?: boolean;
}
interface SearchProps {
  value?: string;
  placeholder?: string;
  count?: number;
}
interface SelectProps {
  options?: string[];
  value?: number;
  label?: string;
  icon?: string;
}
interface SwatchesProps {
  value?: number;
  label?: string;
}
interface WheelProps {
  value?: number;
  spring?: boolean;
  label?: string;
  min?: number;
  max?: number;
  step?: number;
}
interface PlayOrbProps {
  playing?: boolean;
  size?: number;
}
interface RecordButtonProps {
  state?: string;
  size?: number;
}
interface LcdProps {
  beats?: number;
  bpm?: number;
  signature?: number;
  mode?: string;
  playing?: boolean;
  key?: string;
}
interface TransportProps {
  playing?: boolean;
  recording?: boolean;
  loop?: boolean;
  metro?: boolean;
  bpm?: number;
  beats?: number;
}
interface TapTempoProps {
  value?: number;
}
interface MetronomeProps {
  bpm?: number;
  playing?: boolean;
  sound?: boolean;
}
interface CountInProps {
  from?: number;
  bpm?: number;
}
interface StepSequencerProps {
  rows?: string[];
  steps?: number;
  bpm?: number;
  playing?: boolean;
  pattern?: any[];
}
interface DrumPadsProps {
  labels?: string[];
  bank?: string;
}
interface PianoProps {
  from?: number;
  octaves?: number;
  held?: any[];
  scale?: any[];
}
interface PianoRollProps {
  low?: number;
  high?: number;
  beats?: number;
  grid?: number;
  bpm?: number;
  playing?: boolean;
  color?: number;
  notes?: any[];
}
interface VelocityLaneProps {
  values?: number[];
  color?: number;
  label?: string;
}
interface PatternBankProps {
  count?: number;
  value?: number;
  queued?: number;
  filled?: number[];
}
interface KeyWheelProps {
  value?: number;
  mode?: string;
}
interface ArpeggiatorProps {
  mode?: number;
  rate?: number;
  octaves?: number;
  on?: boolean;
  chord?: number[];
}
interface RulerProps {
  bars?: number;
  position?: number;
  loopFrom?: number;
  loopTo?: number;
  loop?: boolean;
  markers?: any[];
}
interface TrackHeaderProps {
  name?: string;
  color?: number;
  icon?: string;
  mute?: boolean;
  solo?: boolean;
  armed?: boolean;
  volume?: number;
  demo?: boolean;
  selected?: boolean;
}
interface ClipProps {
  name?: string;
  type?: string;
  color?: number;
  seed?: number;
  selected?: boolean;
  muted?: boolean;
  looped?: boolean;
}
interface ArrangementProps {
  bars?: number;
  bpm?: number;
  playing?: boolean;
  position?: number;
  tracks?: any[];
  clips?: any[];
}
interface AutomationLaneProps {
  points?: any[];
  label?: string;
  color?: number;
}
interface MinimapProps {
  from?: number;
  to?: number;
  position?: number;
  rows?: number;
}
interface TakesProps {
  takes?: string[];
  segments?: any[];
}
interface ClipLauncherProps {
  tracks?: string[];
  scenes?: string[];
  bpm?: number;
  cells?: any[];
}
interface LooperProps {
  state?: string;
  bpm?: number;
  bars?: number;
}
interface CrossfaderProps {
  value?: number;
  min?: number;
  max?: number;
  step?: number;
  a?: string;
  b?: string;
}
interface MeterProps {
  left?: number;
  right?: number;
  demo?: boolean;
  seed?: number;
  gain?: number;
  horizontal?: boolean;
  height?: number;
}
interface VuMeterProps {
  value?: number;
  demo?: boolean;
  label?: string;
}
interface GainReductionProps {
  value?: number;
  max?: number;
  demo?: boolean;
  label?: string;
}
interface ChannelStripProps {
  name?: string;
  color?: number;
  icon?: string;
  volume?: number;
  pan?: number;
  mute?: boolean;
  solo?: boolean;
  armed?: boolean;
  demo?: boolean;
  master?: boolean;
  inserts?: string[];
  height?: number;
}
interface MixerProps {
  demo?: boolean;
  channels?: any[];
}
interface SendsProps {
  sends?: any[];
}
interface RoutingMatrixProps {
  inputs?: string[];
  outputs?: string[];
  links?: any[];
}
interface EnvelopeProps {
  attack?: number;
  decay?: number;
  sustain?: number;
  release?: number;
  max?: number;
}
interface EqProps {
  demo?: boolean;
  bands?: any[];
}
interface OscillatorProps {
  wave?: string;
  warp?: number;
}
interface FilterProps {
  cutoff?: number;
  resonance?: number;
  type?: string;
  demo?: boolean;
}
interface LfoProps {
  rate?: number;
  depth?: number;
  wave?: string;
}
interface SampleEditorProps {
  name?: string;
  seconds?: number;
  start?: number;
  end?: number;
  fadeIn?: number;
  fadeOut?: number;
  playing?: boolean;
  seed?: number;
}
interface CompressorProps {
  threshold?: number;
  ratio?: number;
  knee?: number;
  makeup?: number;
  demo?: boolean;
}
interface DelayProps {
  time?: number;
  feedback?: number;
  mix?: number;
  pingpong?: boolean;
}
interface ReverbProps {
  size?: number;
  decay?: number;
  damping?: number;
}
interface PresetPickerProps {
  presets?: string[];
  value?: number;
  dirty?: boolean;
}
interface DeviceProps {
  label?: string;
  on?: boolean;
  open?: boolean;
}
interface EffectRackProps {
  effects?: any[];
}
interface ModMatrixProps {
  sources?: string[];
  targets?: string[];
  amounts?: any[];
}
interface SpectrumProps {
  demo?: boolean;
  bars?: number;
}
interface OscilloscopeProps {
  demo?: boolean;
}
interface SpectrogramProps {
  demo?: boolean;
}
interface GoniometerProps {
  demo?: boolean;
}
interface LoudnessProps {
  value?: number;
  target?: number;
  demo?: boolean;
}
interface TunerProps {
  frequency?: number;
  demo?: boolean;
  a4?: number;
}
interface LoadMeterProps {
  cpu?: number;
  demo?: boolean;
}
interface TitleBarProps {
  label?: string;
  app?: string;
  icon?: string;
  dirty?: boolean;
  active?: boolean;
}
interface MenuBarProps {
  menus?: any[];
}
interface TabsProps {
  tabs?: any[];
  value?: number;
  closable?: boolean;
}
interface DockProps {
  items?: any[];
  value?: number;
}
interface PanelProps {
  label?: string;
  icon?: string;
  open?: boolean;
  collapsible?: boolean;
}
interface SplitViewProps {
  ratio?: number;
  vertical?: boolean;
  min?: number;
  label?: string;
}
interface TreeProps {
  nodes?: any[];
}
interface SoundListProps {
  sounds?: any[];
  filter?: string;
}
interface ToolbarProps {
  tools?: any[];
  value?: number;
  snap?: boolean;
}
interface ZoomProps {
  value?: number;
  min?: number;
  max?: number;
}
interface BreadcrumbProps {
  path?: string[];
}
interface StatusBarProps {
  state?: string;
  message?: string;
  items?: string[];
}
interface ContextAreaProps {
  items?: any[];
}
interface DialogProps {
  label?: string;
  text?: string;
  icon?: string;
  actions?: any[];
  inline?: boolean;
}
interface TooltipProps {
  text?: string;
  keys?: string;
  side?: string;
}
interface PopoverProps {
  label?: string;
  icon?: string;
}
interface CommandPaletteProps {
  commands?: any[];
  inline?: boolean;
}
interface ProgressProps {
  value?: number;
  label?: string;
  state?: string;
  indeterminate?: boolean;
}
interface SpinnerProps {
  size?: number;
  label?: string;
}
interface BadgeProps {
  label?: string;
  tone?: string;
  icon?: string;
  live?: boolean;
}
interface AlertProps {
  tone?: string;
  label?: string;
  text?: string;
  action?: string;
}
interface EmptyStateProps {
  icon?: string;
  label?: string;
  text?: string;
  action?: string;
}
interface SkeletonProps {
  rows?: number;
}
interface DropZoneProps {
  label?: string;
  text?: string;
  accept?: string;
}
interface KbdProps {
  keys?: string;
}
interface WallpaperProps {
  scene?: string;
  bubbles?: boolean;
}
interface SplashProps {
  name?: string;
  version?: string;
  steps?: string[];
  auto?: boolean;
}
interface AvatarProps {
  name?: string;
  color?: number;
  status?: string;
  size?: number;
}
interface BuddyProps {
  color?: number;
  status?: string;
  mood?: string;
  gear?: string;
  size?: number;
  bpm?: number;
  label?: string;
  still?: boolean;
}
interface DisplayPictureProps {
  name?: string;
  status?: string;
  picture?: string;
  src?: string;
  color?: number;
  gear?: string;
  mood?: string;
  frame?: string;
  size?: number;
  badge?: boolean;
}
interface EmoticonProps {
  name?: string;
  size?: number;
}
interface EmoticonPickerProps {

}
interface NudgeProps {
  label?: string;
  target?: string;
}
interface WinkProps {
  kind?: string;
  size?: number;
}
interface PresenceProps {
  name?: string;
  status?: string;
  text?: string;
  color?: number;
  gear?: string;
  picture?: string;
  mood?: string;
}
interface ProfileProps {
  name?: string;
  status?: string;
  message?: string;
  playing?: string;
  color?: number;
  gear?: string;
  picture?: string;
  frame?: string;
}
interface ContactListProps {
  contacts?: any[];
  selected?: number;
}
interface SignInProps {
  label?: string;
  name?: string;
  status?: string;
  color?: number;
  gear?: string;
  busy?: boolean;
}
interface ChatProps {
  contact?: object;
  me?: object;
  messages?: any[];
  typing?: boolean;
  height?: number;
}
interface StylePickerProps {
  value?: string;
  label?: string;
}
declare namespace Fruti {
  type Glass = HTMLElement & Required<GlassProps>;
  type Lens = HTMLElement & Required<LensProps>;
  type Button = HTMLElement & Required<ButtonProps>;
  type IconButton = HTMLElement & Required<IconButtonProps>;
  type Toggle = HTMLElement & Required<ToggleProps>;
  type Segmented = HTMLElement & Required<SegmentedProps>;
  type SplitButton = HTMLElement & Required<SplitButtonProps>;
  type Favorite = HTMLElement & Required<FavoriteProps>;
  type Knob = HTMLElement & Required<KnobProps>;
  type Fader = HTMLElement & Required<FaderProps>;
  type Slider = HTMLElement & Required<SliderProps>;
  type Range = HTMLElement & Required<RangeProps>;
  type XYPad = HTMLElement & Required<XYPadProps>;
  type NumberDrag = HTMLElement & Required<NumberDragProps>;
  type Switch = HTMLElement & Required<SwitchProps>;
  type Checkbox = HTMLElement & Required<CheckboxProps>;
  type Radio = HTMLElement & Required<RadioProps>;
  type Field = HTMLElement & Required<FieldProps>;
  type Search = HTMLElement & Required<SearchProps>;
  type Select = HTMLElement & Required<SelectProps>;
  type Swatches = HTMLElement & Required<SwatchesProps>;
  type Wheel = HTMLElement & Required<WheelProps>;
  type PlayOrb = HTMLElement & Required<PlayOrbProps>;
  type RecordButton = HTMLElement & Required<RecordButtonProps>;
  type Lcd = HTMLElement & Required<LcdProps>;
  type Transport = HTMLElement & Required<TransportProps>;
  type TapTempo = HTMLElement & Required<TapTempoProps>;
  type Metronome = HTMLElement & Required<MetronomeProps>;
  type CountIn = HTMLElement & Required<CountInProps>;
  type StepSequencer = HTMLElement & Required<StepSequencerProps>;
  type DrumPads = HTMLElement & Required<DrumPadsProps>;
  type Piano = HTMLElement & Required<PianoProps>;
  type PianoRoll = HTMLElement & Required<PianoRollProps>;
  type VelocityLane = HTMLElement & Required<VelocityLaneProps>;
  type PatternBank = HTMLElement & Required<PatternBankProps>;
  type KeyWheel = HTMLElement & Required<KeyWheelProps>;
  type Arpeggiator = HTMLElement & Required<ArpeggiatorProps>;
  type Ruler = HTMLElement & Required<RulerProps>;
  type TrackHeader = HTMLElement & Required<TrackHeaderProps>;
  type Clip = HTMLElement & Required<ClipProps>;
  type Arrangement = HTMLElement & Required<ArrangementProps>;
  type AutomationLane = HTMLElement & Required<AutomationLaneProps>;
  type Minimap = HTMLElement & Required<MinimapProps>;
  type Takes = HTMLElement & Required<TakesProps>;
  type ClipLauncher = HTMLElement & Required<ClipLauncherProps>;
  type Looper = HTMLElement & Required<LooperProps>;
  type Crossfader = HTMLElement & Required<CrossfaderProps>;
  type Meter = HTMLElement & Required<MeterProps>;
  type VuMeter = HTMLElement & Required<VuMeterProps>;
  type GainReduction = HTMLElement & Required<GainReductionProps>;
  type ChannelStrip = HTMLElement & Required<ChannelStripProps>;
  type Mixer = HTMLElement & Required<MixerProps>;
  type Sends = HTMLElement & Required<SendsProps>;
  type RoutingMatrix = HTMLElement & Required<RoutingMatrixProps>;
  type Envelope = HTMLElement & Required<EnvelopeProps>;
  type Eq = HTMLElement & Required<EqProps>;
  type Oscillator = HTMLElement & Required<OscillatorProps>;
  type Filter = HTMLElement & Required<FilterProps>;
  type Lfo = HTMLElement & Required<LfoProps>;
  type SampleEditor = HTMLElement & Required<SampleEditorProps>;
  type Compressor = HTMLElement & Required<CompressorProps>;
  type Delay = HTMLElement & Required<DelayProps>;
  type Reverb = HTMLElement & Required<ReverbProps>;
  type PresetPicker = HTMLElement & Required<PresetPickerProps>;
  type Device = HTMLElement & Required<DeviceProps>;
  type EffectRack = HTMLElement & Required<EffectRackProps>;
  type ModMatrix = HTMLElement & Required<ModMatrixProps>;
  type Spectrum = HTMLElement & Required<SpectrumProps>;
  type Oscilloscope = HTMLElement & Required<OscilloscopeProps>;
  type Spectrogram = HTMLElement & Required<SpectrogramProps>;
  type Goniometer = HTMLElement & Required<GoniometerProps>;
  type Loudness = HTMLElement & Required<LoudnessProps>;
  type Tuner = HTMLElement & Required<TunerProps>;
  type LoadMeter = HTMLElement & Required<LoadMeterProps>;
  type TitleBar = HTMLElement & Required<TitleBarProps>;
  type MenuBar = HTMLElement & Required<MenuBarProps>;
  type Tabs = HTMLElement & Required<TabsProps>;
  type Dock = HTMLElement & Required<DockProps>;
  type Panel = HTMLElement & Required<PanelProps>;
  type SplitView = HTMLElement & Required<SplitViewProps>;
  type Tree = HTMLElement & Required<TreeProps>;
  type SoundList = HTMLElement & Required<SoundListProps>;
  type Toolbar = HTMLElement & Required<ToolbarProps>;
  type Zoom = HTMLElement & Required<ZoomProps>;
  type Breadcrumb = HTMLElement & Required<BreadcrumbProps>;
  type StatusBar = HTMLElement & Required<StatusBarProps>;
  type ContextArea = HTMLElement & Required<ContextAreaProps>;
  type Dialog = HTMLElement & Required<DialogProps>;
  type Tooltip = HTMLElement & Required<TooltipProps>;
  type Popover = HTMLElement & Required<PopoverProps>;
  type CommandPalette = HTMLElement & Required<CommandPaletteProps>;
  type Progress = HTMLElement & Required<ProgressProps>;
  type Spinner = HTMLElement & Required<SpinnerProps>;
  type Badge = HTMLElement & Required<BadgeProps>;
  type Alert = HTMLElement & Required<AlertProps>;
  type EmptyState = HTMLElement & Required<EmptyStateProps>;
  type Skeleton = HTMLElement & Required<SkeletonProps>;
  type DropZone = HTMLElement & Required<DropZoneProps>;
  type Kbd = HTMLElement & Required<KbdProps>;
  type Wallpaper = HTMLElement & Required<WallpaperProps>;
  type Splash = HTMLElement & Required<SplashProps>;
  type Avatar = HTMLElement & Required<AvatarProps>;
  type Buddy = HTMLElement & Required<BuddyProps>;
  type DisplayPicture = HTMLElement & Required<DisplayPictureProps>;
  type Emoticon = HTMLElement & Required<EmoticonProps>;
  type EmoticonPicker = HTMLElement & Required<EmoticonPickerProps>;
  type Nudge = HTMLElement & Required<NudgeProps>;
  type Wink = HTMLElement & Required<WinkProps>;
  type Presence = HTMLElement & Required<PresenceProps>;
  type Profile = HTMLElement & Required<ProfileProps>;
  type ContactList = HTMLElement & Required<ContactListProps>;
  type SignIn = HTMLElement & Required<SignInProps>;
  type Chat = HTMLElement & Required<ChatProps>;
  type StylePicker = HTMLElement & Required<StylePickerProps>;
  function toast(text: string, options?: { tone?: 'accent' | 'go' | 'warn' | 'stop'; icon?: string; action?: string; run?: () => void; time?: number }): () => void;
  function menu(items: any[], at: Element | { x: number; y: number }, focus?: boolean): Promise<void>;
}
interface HTMLElementTagNameMap {
  'fru-glass': Fruti.Glass;
  'fru-lens': Fruti.Lens;
  'fru-button': Fruti.Button;
  'fru-icon-button': Fruti.IconButton;
  'fru-toggle': Fruti.Toggle;
  'fru-segmented': Fruti.Segmented;
  'fru-split-button': Fruti.SplitButton;
  'fru-favorite': Fruti.Favorite;
  'fru-knob': Fruti.Knob;
  'fru-fader': Fruti.Fader;
  'fru-slider': Fruti.Slider;
  'fru-range': Fruti.Range;
  'fru-xypad': Fruti.XYPad;
  'fru-number-drag': Fruti.NumberDrag;
  'fru-switch': Fruti.Switch;
  'fru-checkbox': Fruti.Checkbox;
  'fru-radio': Fruti.Radio;
  'fru-field': Fruti.Field;
  'fru-search': Fruti.Search;
  'fru-select': Fruti.Select;
  'fru-swatches': Fruti.Swatches;
  'fru-wheel': Fruti.Wheel;
  'fru-play-orb': Fruti.PlayOrb;
  'fru-record-button': Fruti.RecordButton;
  'fru-lcd': Fruti.Lcd;
  'fru-transport': Fruti.Transport;
  'fru-tap-tempo': Fruti.TapTempo;
  'fru-metronome': Fruti.Metronome;
  'fru-count-in': Fruti.CountIn;
  'fru-step-sequencer': Fruti.StepSequencer;
  'fru-drum-pads': Fruti.DrumPads;
  'fru-piano': Fruti.Piano;
  'fru-piano-roll': Fruti.PianoRoll;
  'fru-velocity-lane': Fruti.VelocityLane;
  'fru-pattern-bank': Fruti.PatternBank;
  'fru-key-wheel': Fruti.KeyWheel;
  'fru-arpeggiator': Fruti.Arpeggiator;
  'fru-ruler': Fruti.Ruler;
  'fru-track-header': Fruti.TrackHeader;
  'fru-clip': Fruti.Clip;
  'fru-arrangement': Fruti.Arrangement;
  'fru-automation-lane': Fruti.AutomationLane;
  'fru-minimap': Fruti.Minimap;
  'fru-takes': Fruti.Takes;
  'fru-clip-launcher': Fruti.ClipLauncher;
  'fru-looper': Fruti.Looper;
  'fru-crossfader': Fruti.Crossfader;
  'fru-meter': Fruti.Meter;
  'fru-vu-meter': Fruti.VuMeter;
  'fru-gain-reduction': Fruti.GainReduction;
  'fru-channel-strip': Fruti.ChannelStrip;
  'fru-mixer': Fruti.Mixer;
  'fru-sends': Fruti.Sends;
  'fru-routing-matrix': Fruti.RoutingMatrix;
  'fru-envelope': Fruti.Envelope;
  'fru-eq': Fruti.Eq;
  'fru-oscillator': Fruti.Oscillator;
  'fru-filter': Fruti.Filter;
  'fru-lfo': Fruti.Lfo;
  'fru-sample-editor': Fruti.SampleEditor;
  'fru-compressor': Fruti.Compressor;
  'fru-delay': Fruti.Delay;
  'fru-reverb': Fruti.Reverb;
  'fru-preset-picker': Fruti.PresetPicker;
  'fru-device': Fruti.Device;
  'fru-effect-rack': Fruti.EffectRack;
  'fru-mod-matrix': Fruti.ModMatrix;
  'fru-spectrum': Fruti.Spectrum;
  'fru-oscilloscope': Fruti.Oscilloscope;
  'fru-spectrogram': Fruti.Spectrogram;
  'fru-goniometer': Fruti.Goniometer;
  'fru-loudness': Fruti.Loudness;
  'fru-tuner': Fruti.Tuner;
  'fru-load-meter': Fruti.LoadMeter;
  'fru-title-bar': Fruti.TitleBar;
  'fru-menu-bar': Fruti.MenuBar;
  'fru-tabs': Fruti.Tabs;
  'fru-dock': Fruti.Dock;
  'fru-panel': Fruti.Panel;
  'fru-split-view': Fruti.SplitView;
  'fru-tree': Fruti.Tree;
  'fru-sound-list': Fruti.SoundList;
  'fru-toolbar': Fruti.Toolbar;
  'fru-zoom': Fruti.Zoom;
  'fru-breadcrumb': Fruti.Breadcrumb;
  'fru-status-bar': Fruti.StatusBar;
  'fru-context-area': Fruti.ContextArea;
  'fru-dialog': Fruti.Dialog;
  'fru-tooltip': Fruti.Tooltip;
  'fru-popover': Fruti.Popover;
  'fru-command-palette': Fruti.CommandPalette;
  'fru-progress': Fruti.Progress;
  'fru-spinner': Fruti.Spinner;
  'fru-badge': Fruti.Badge;
  'fru-alert': Fruti.Alert;
  'fru-empty-state': Fruti.EmptyState;
  'fru-skeleton': Fruti.Skeleton;
  'fru-drop-zone': Fruti.DropZone;
  'fru-kbd': Fruti.Kbd;
  'fru-wallpaper': Fruti.Wallpaper;
  'fru-splash': Fruti.Splash;
  'fru-avatar': Fruti.Avatar;
  'fru-buddy': Fruti.Buddy;
  'fru-display-picture': Fruti.DisplayPicture;
  'fru-emoticon': Fruti.Emoticon;
  'fru-emoticon-picker': Fruti.EmoticonPicker;
  'fru-nudge': Fruti.Nudge;
  'fru-wink': Fruti.Wink;
  'fru-presence': Fruti.Presence;
  'fru-profile': Fruti.Profile;
  'fru-contact-list': Fruti.ContactList;
  'fru-sign-in': Fruti.SignIn;
  'fru-chat': Fruti.Chat;
  'fru-style-picker': Fruti.StylePicker;
}
