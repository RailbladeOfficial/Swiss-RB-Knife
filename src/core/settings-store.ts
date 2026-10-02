/* =============================================================================
   SETTINGS STORE: the shape of App Settings, its defaults, and the live copy
   -----------------------------------------------------------------------------
   Split out of shell.ts so the modules that only need to READ a setting no
   longer have to import shell to get one.

   That matters beyond tidiness. shell, theme-core, cycle-theme, theme-editor
   and others import each other in a loop, and a loop is what made the app open
   to a blank window once already. random-theme.ts and theme-core.ts reached
   into shell for exactly one thing, `settings`; pointing them here instead
   takes random-theme out of the loop entirely and removes three edges from it.

   This file imports ONLY theme-ids.ts, which itself imports nothing, so it is
   never the late half of a circular import. Keep it that way: put anything that
   needs flash(), the DOM, or Tauri in shell.ts instead. Loading and saving
   still live there for that reason.
============================================================================= */

import { DEFAULT_THEME_ID } from "../theme/theme-ids";
// Also a leaf: it imports nothing, so it keeps this file out of the loop too.
import { freshGlobalMenu, type GlobalMenuItemState, type GlobalMenuSort } from "./global-menu";

export type SidebarItemState = {
  key: string;
  pinned: boolean;
  /** Epoch ms this tool was last opened. Absent until it has been. Feeds the
   *  Most Recent sort. */
  lastUsedAt?: number;
  /** How many times it has been opened. Feeds the Most Used sort. */
  useCount?: number;
};

export type SidebarSortMode = "classic" | "az" | "za" | "recent" | "used" | "custom";

export const SIDEBAR_SORT_MODES: SidebarSortMode[] = ["classic", "az", "za", "recent", "used", "custom"];

/** The places a scrollbar can be switched on, each on its own. Where two
 *  overlap, the innermost wins: a text box inside a modal follows Text Boxes,
 *  and a modal follows Modals rather than App Overall. */
export type ScrollbarArea = "app" | "modals" | "menus" | "text" | "whiteboard" | "columns";

/** In the order the Scrollbars modal lists them: the app-wide areas first,
 *  then the ones that belong to a single tool. */
export const SCROLLBAR_AREAS: ScrollbarArea[] = ["app", "modals", "menus", "text", "whiteboard", "columns"];

/** Keeps the known areas from whatever was stored, once each and in the
 *  fixed order. An unknown name is dropped rather than failing the whole
 *  list, so an area retired in a later version costs nothing. */
export function normalizeScrollbarAreas(raw: unknown): ScrollbarArea[] {
  if (!Array.isArray(raw)) return [];
  return SCROLLBAR_AREAS.filter((area) => raw.includes(area));
}

export type ShellSettings = {
  fontScale: number;
  hour12: boolean;
  americanDates: boolean;
  solidModals: boolean;
  startupTarget: string;
  theme: string;
  randomPersistent: boolean;
  randomHarmonized: boolean;
  /** Order themes advance through: "sequential" walks the pool in order,
   *  "random" jumps to a random other pool member each time. */
  cycleOrder: "sequential" | "random";
  /** What advances the cycle: "click" reacts to any button click, "everything"
   *  additionally reacts to the same field-commit/change events Random's
   *  Regenerative mode does, "time" advances on a fixed interval instead of
   *  user interaction (see cycleIntervalAmount/cycleIntervalUnit); "onStartup"
   *  advances exactly once per session, the moment the app finishes loading
   *  settings, and never again on its own after that.
   *
   *  "dayNight" is the odd one out: it doesn't advance a pointer through the
   *  pool at all, it alternates between exactly two themes on a clock window
   *  (see the four cycleDay/cycleNight fields below). Order, Include Custom and
   *  Restrict to Holiday Season have nothing to act on in that mode and are
   *  hidden while it's selected; Holiday Overrides still apply, since that's
   *  a force-switch checked ahead of every other rule. */
  cycleTrigger: "onStartup" | "time" | "everything" | "click" | "dayNight";
  cycleIntervalAmount: number;
  cycleIntervalUnit: "seconds" | "minutes" | "hours" | "days";
  /** Off by default: whether saved Custom Themes are included in the cycle
   *  pool alongside the built-in Main/Holiday/Special themes. */
  cycleIncludeCustom: boolean;
  /** Off by default: force-switches to the matching Holiday theme on its
   *  real-world date, overriding whatever would otherwise be showing.
   *  Despite the cycle* name (kept so the persisted key needs no migration)
   *  this is app-wide, not a Cycle rule: it applies to a fixed, Random or
   *  Custom theme too, and is exposed on both the Cycle and the Preferences
   *  tab of the theme picker. Independent of cycleHolidaySeasonOnly, combine
   *  both if you want a Holiday theme to appear ONLY by being force-switched
   *  to. */
  cycleHolidayOverride: boolean;
  /** Off by default, independent of cycleHolidayOverride: keeps each Holiday
   *  theme out of the normal cycle pool except during its own window (so it
   *  can still turn up via ordinary click/interaction/time advances, just
   *  not year-round). */
  cycleHolidaySeasonOnly: boolean;
  /** Off by default: widens each Holiday theme's active window to its
   *  traditional season (e.g. all of October for Halloween) instead of just
   *  its exact date, shared by both settings above, wherever either is on.
   *  App-wide for the same reason cycleHolidayOverride is, and exposed
   *  alongside it on both tabs. */
  cycleHolidayFullSeason: boolean;
  /** Which pool member (built-in theme id or custom theme id) Cycle mode is
   *  currently showing, persisted so reopening the app doesn't jump. */
  cycleCurrentThemeId: string;
  /** Epoch ms of the last cycle advance. The anchor the "time" trigger
   *  counts from, persisted so the countdown survives an app restart. */
  cycleLastAdvance: number;
  /** Day/Night mode (the "dayNight" trigger): the two themes it alternates
   *  between. Either may be a built-in theme id or a saved custom theme's id;
   *  one that no longer resolves falls back at paint time rather than pointing
   *  themeLink at a missing file. */
  cycleDayThemeId: string;
  cycleNightThemeId: string;
  /** The clock window that counts as "day", as "HH:MM" 24-hour local strings
   *  (the format <input type="time"> reads and writes, so the controls need no
   *  conversion). The window is allowed to wrap midnight: a start of 20:00 with
   *  an end of 06:00 is a perfectly good overnight "day". Start equal to end
   *  means the day theme runs the whole 24 hours. */
  cycleDayStart: string;
  cycleDayEnd: string;
  /** On by default: master switch for every theme's canvas animation (snow,
   *  lightning, fireworks, …). Off suppresses all of them and hides the
   *  per-theme opt-outs below, which only make sense while this is on. */
  themeAnimations: boolean;
  /** Theme ids whose animation is individually switched off while
   *  themeAnimations is still on, e.g. keeping Christmas snow but dropping
   *  Halloween's lightning. Stored as an opt-OUT list so a newly added effect
   *  is enabled by default without needing a migration. */
  themeAnimationsOff: string[];
  appLock: boolean;
  lockCredentialType: "pin" | "password";
  soundPack: string;
  /** Toast cue loudness in decibels, relative to the volume the app has always
   *  played at. 0 is that original level and the default; the usable range is
   *  -25 to +5, with CUE_VOLUME_MUTED_DB one step below the bottom standing
   *  for silence. Decibels rather than a 0-100 percentage because loudness is
   *  perceived logarithmically, so equal dB steps sound like equal steps. */
  toastVolumeDb: number;
  /** Which cue plays on a button press, by SoundEffect id from
   *  sound-manifest.ts's BUTTON_SOUNDS. Empty string is None, and is the
   *  default: an install that never opens the Audio tab stays silent on
   *  clicks, exactly as it was before this existed. An id whose file has
   *  since left the folder resolves to null and plays nothing. */
  buttonSoundId: string;
  /** Button-cue loudness, same decibel scale and range as toastVolumeDb but
   *  its own level, since a click cue fires far more often than a toast and
   *  usually wants to sit well under it. */
  buttonVolumeDb: number;
  /** Which cue plays when a modal opens, by SoundEffect id from
   *  sound-manifest.ts's MODAL_SOUNDS. Empty string is None (default). */
  modalSoundId: string;
  /** Modal-cue loudness, same scale as the two above. */
  modalVolumeDb: number;
  /** Opt-in: run a single GitHub Releases check on startup (and on enable).
   *  Off by default. The app is offline-by-default and only touches the
   *  network when this is explicitly turned on. */
  autoCheckUpdates: boolean;
  /** How loudly a found update announces itself once per run, false (default)
   *  is Gentle, a toast; true is Aggressive, a modal you have to dismiss.
   *  Mirrors Auto-Backup's reminder mode. The passive signals (sidebar pulse,
   *  Home top-bar line, About notice) show in BOTH modes. This only picks
   *  which one-shot announcement rides along with them. */
  updateNotifyAggressive: boolean;
  /** The release tag the user chose to "ignore" (e.g. "v0.3.4"). A release
   *  NEWER than this re-surfaces the notice; this exact one stays silent.
   *  Empty string = nothing ignored. */
  ignoredUpdateVersion: string;
  /** Sidebar/Home-dashboard tool order + pin state, edited via the "Edit
   *  Sidebar" modal. Pinned items (in this array order) appear on the
   *  sidebar and Home dashboard; unpinned items are hidden from both but
   *  keep all their own data/settings untouched. */
  sidebarItems: SidebarItemState[];
  sidebarSort: SidebarSortMode;
  /** Whether the sidebar and Home dashboard are broken up by category
   *  heading. Off by default: the flat list is what the app has shipped
   *  with, and headings only start paying for themselves once the tool
   *  count outgrows a single glance.
   *
   *  This is display-only. It never touches sidebarItems, so a tool's key,
   *  order and pin state survive switching it on and back off, and a tool's
   *  category can be re-assigned in ALL_TOOLS without a settings migration. */
  toolCategories: boolean;
  /** Which areas show a scrollbar. Empty by default: every scrollbar in the
   *  app is hidden unless its area is listed here. */
  scrollbars: ScrollbarArea[];
  /** The app-wide right-click rows: which show, and their order under the
   *  Custom sort. See core/global-menu.ts. */
  globalMenuItems: GlobalMenuItemState[];
  globalMenuSort: GlobalMenuSort;
  /** Shows Toggle View in the right-click menu while a view mode has hidden
   *  the sidebar and title bar, even if it is switched off. In those modes
   *  the menu is the only way back by mouse, and Toggle View is the row that
   *  brings everything else back. On by default. */
  globalMenuKeepViewInImmersive: boolean;
};

export const DEFAULT_SETTINGS: ShellSettings = {
  fontScale: 0,
  hour12: false,
  americanDates: false,
  solidModals: true,
  startupTarget: "lastView",
  theme: DEFAULT_THEME_ID,
  randomPersistent: true,
  randomHarmonized: true,
  cycleOrder: "sequential",
  cycleTrigger: "click",
  cycleIntervalAmount: 1,
  cycleIntervalUnit: "hours",
  cycleIncludeCustom: false,
  cycleHolidayOverride: false,
  cycleHolidaySeasonOnly: false,
  cycleHolidayFullSeason: false,
  cycleCurrentThemeId: "",
  cycleLastAdvance: 0,
  cycleDayThemeId: "light",
  cycleNightThemeId: "dark",
  cycleDayStart: "07:00",
  cycleDayEnd: "19:00",
  themeAnimations: true,
  themeAnimationsOff: [],
  appLock: false,
  lockCredentialType: "pin",
  soundPack: "default",
  toastVolumeDb: 0, // 0 dB = the level the app shipped with
  buttonSoundId: "", // None: clicks are silent unless a cue is chosen
  buttonVolumeDb: 0,
  modalSoundId: "", // None
  modalVolumeDb: 0,
  autoCheckUpdates: false,
  updateNotifyAggressive: false, // Gentle by default
  ignoredUpdateVersion: "",
  // Placeholder, always overridden with freshSidebarItems() wherever settings
  // get reset to defaults (see the comment on that function for why).
  sidebarItems: [],
  sidebarSort: "classic",
  toolCategories: false,
  scrollbars: [],
  globalMenuItems: freshGlobalMenu(),
  globalMenuSort: "classic",
  globalMenuKeepViewInImmersive: true,
};

/** The live settings object. Exported as a `let` so importers see reassignments
 *  (ES modules give them a live view, not a copy). Reassign ONLY through
 *  setSettings(), so there is a single place to look when tracing a change.
 *
 *  sidebarItems starts empty rather than fully populated: filling it needs
 *  ALL_TOOLS, which lives in shell.ts, and reaching for that here would put
 *  this file back in the import loop. shell.ts overwrites it via setSettings()
 *  as it starts, before any screen renders. */
export let settings: ShellSettings = { ...DEFAULT_SETTINGS };

/** Replaces the live settings object. */
export function setSettings(next: ShellSettings): void {
  settings = next;
}
