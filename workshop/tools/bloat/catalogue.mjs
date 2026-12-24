/**
 * What Workshop knows about common programs, in plain words. The first rule that fits decides.
 *
 * `say` is `go` (most people can remove it), `ask` (keep it if you use it) or `stay` (Windows, a driver or another
 * program needs it, so it can't be ticked). Anything without a rule is `unknown`: Workshop says so and doesn't guess.
 *
 * `called` is a name for an app that Windows only has a number for.
 *
 * `app` is matched against a Store app's package name, `name` and `maker` against a program's own.
 */
const app = (say, test, what, more) => ({ say, app: test, what, ...more });
const program = (say, test, what, more) => ({ say, name: test, what, ...more });

const DRIVER = 'Part of a driver. Your screen, sound, network or other hardware can stop working without it.';
const SHARED = 'Other programs and games need this to run. There can be several, and that’s normal.';
const PICTURES = 'Lets Windows open some kinds of pictures and videos.';

export const RULES = [
  // ---- Store apps that have to stay ----
  app(
    'stay',
    /^Microsoft\.(WindowsStore|StorePurchaseApp|DesktopAppInstaller|Winget)/i,
    'The Microsoft Store itself, and how it installs things.',
  ),
  app('stay', /^Microsoft\.(HEIF|HEVC|VP9|Webp|WebMedia|AV1|AVC|MPEG2|Raw)/i, PICTURES),
  app(
    'stay',
    /^Microsoft\.(SecHealthUI|LanguageExperiencePack|ApplicationCompatibility|WindowsAppRuntime|WinAppRuntime|UI\.|VCLibs|NET\.|Services\.)/i,
    'Part of Windows.',
  ),
  app(
    'stay',
    /^Microsoft\.(XboxIdentityProvider|Xbox\.TCUI)$/i,
    'Signs you in to Xbox and to some games. Those games won’t start without it.',
  ),
  app(
    'stay',
    /^(NVIDIACorp|RealtekSemiconductor|AppUp\.Intel|AdvancedMicroDevices|DolbyLaboratories|DTSInc|Synaptics|ELANMicro|WavesAudio)/i,
    DRIVER,
  ),
  app(
    'stay',
    /^(MicrosoftWindows\.(?!Client\.WebExperience|CrossDevice)|Windows\.|Microsoft\.Windows\.(?!DevHome|Photos)|Microsoft\.MicrosoftEdge|Microsoft\.(LockApp|AAD|Win32WebView|BioEnrollment|AsyncText|CredDialog|ECApp|AccountsControl))/i,
    'Part of Windows.',
  ),

  // ---- Store apps most people can do without ----
  app('go', /^king\.com\./i, 'A game that Windows adds by itself.'),
  app(
    'go',
    /(CandyCrush|BubbleWitch|MarchofEmpires|HiddenCity|Asphalt8|FarmVille|RoyalRevolt|DisneyMagicKingdoms|CaesarsSlots|CookingFever)/i,
    'A game that Windows adds by itself.',
  ),
  app('go', /^Microsoft\.MicrosoftSolitaireCollection$/i, 'Card games with adverts in them.'),
  app('go', /^Microsoft\.SkypeApp$/i, 'Skype closed in 2025, so this doesn’t do anything any more.'),
  app('go', /^Microsoft\.549981C3F5F10$/i, 'Cortana, the old voice helper. Microsoft switched it off.', {
    called: 'Cortana',
  }),
  app('go', /^Microsoft\.Windows\.DevHome$/i, 'Dev Home, a page for programmers that Microsoft has stopped.'),
  app(
    'go',
    /^Microsoft\.(MixedReality\.Portal|Microsoft3DViewer|Print3D|3DBuilder)$/i,
    'For 3D models and old headsets. Most people never open it.',
  ),
  app(
    'go',
    /^Microsoft\.(Getstarted|WindowsFeedbackHub)$/i,
    'Tips about Windows, or a form to send Microsoft your opinion.',
  ),
  app(
    'go',
    /^Microsoft\.(BingNews|News|BingFinance|BingSports|BingTravel|BingFoodAndDrink|BingHealthAndFitness)$/i,
    'News and adverts from Microsoft. The same is on the web.',
  ),
  app(
    'go',
    /^Microsoft\.(Wallet|OneConnect|NetworkSpeedTest|Messaging|Office\.Sway)$/i,
    'An old Microsoft app that hardly anyone uses.',
  ),

  // ---- Store apps that depend on you ----
  app(
    'ask',
    /^microsoft\.windowscommunicationsapps$|^Microsoft\.People$/i,
    'The old Mail, Calendar and People. They stopped working at the end of 2024, but old emails or contacts can still be saved in them. Look first.',
  ),
  app('ask', /^Microsoft\.(GamingApp|XboxApp)$/i, 'The Xbox app. You need it for Game Pass.'),
  app(
    'ask',
    /^Microsoft\.(XboxGamingOverlay|XboxGameOverlay|XboxSpeechToTextOverlay)$/i,
    'The Game Bar that opens with Windows + G. It also records your screen in games.',
  ),
  app(
    'ask',
    /^Microsoft\.(YourPhone|WindowsPhone)$|CrossDevice/i,
    'Phone Link: your phone’s messages and photos on your PC.',
  ),
  app(
    'ask',
    /^MicrosoftWindows\.Client\.WebExperience$/i,
    'The widgets that open from the taskbar, with weather and news.',
  ),
  app('ask', /^Clipchamp\./i, 'Microsoft’s video editor. Remove it if you edit with something else.'),
  app('ask', /^(MicrosoftTeams|MSTeams)$/i, 'Teams, for calls and meetings. Keep it if school or work uses it.'),
  app(
    'ask',
    /^Microsoft\.(OutlookForWindows)$/i,
    'The new Outlook, for email. Remove it if you read your email somewhere else.',
  ),
  app(
    'ask',
    /^Microsoft\.MicrosoftOfficeHub$/i,
    'A page that opens Office files. Word and Excel themselves don’t need it.',
  ),
  app(
    'ask',
    /^Microsoft\.Office\.OneNote$/i,
    'An old OneNote for notes. If you have notes in it, open them in the newer OneNote first.',
  ),
  app('ask', /^Microsoft\.(Copilot|Windows\.Ai\.Copilot)/i, 'Microsoft’s AI helper.'),
  app('ask', /^Microsoft\.(BingSearch)$/i, 'Web results in the Start menu search.'),
  app(
    'ask',
    /^Microsoft\.(BingWeather|WindowsMaps|ZuneVideo|Todos|PowerAutomateDesktop|MicrosoftStickyNotes|MicrosoftJournal|Whiteboard)$/i,
    'Comes with Windows. Handy for some people, never opened by others.',
  ),
  app('ask', /^Microsoft\.ZuneMusic$/i, 'Media Player. Keep it unless you play music and videos with something else.'),
  app(
    'ask',
    /^MicrosoftCorporationII\.(QuickAssist)$/i,
    'Lets someone you trust see your screen to help you. Scammers ask for it too.',
  ),
  app('ask', /^MicrosoftCorporationII\.MicrosoftFamily$/i, 'Screen time and limits for children.'),
  app('ask', /^Microsoft\.GetHelp$/i, 'Windows opens this when you ask it to fix a problem.'),
  app(
    'ask',
    /(LinkedIn|TikTok|Instagram|Facebook|WhatsApp|SpotifyAB|Netflix|DisneyPlus|PrimeVideo|Twitter|Duolingo|PicsArt)/i,
    'Some PCs come with this. Remove it if you never open it. You can still use the website.',
  ),
  app(
    'stay',
    /^Microsoft\.(WindowsCalculator|WindowsNotepad|Paint|MSPaint|ScreenSketch|Windows\.Photos|WindowsCamera|WindowsAlarms|WindowsSoundRecorder|WindowsTerminal)$/i,
    'A small everyday tool from Windows. Worth keeping.',
  ),

  app(
    'ask',
    /WindowsSubsystemForLinux|CanonicalGroup/i,
    'Runs Linux inside Windows. Only programmers need it, but some of their tools stop without it.',
  ),

  // ---- programs that have to stay ----
  program(
    'stay',
    /visual c\+\+|\.net (framework|core|runtime|host|sdk|apphost|targeting|standard|toolset|\d)|windows desktop runtime|asp\.net core|webview2|vulkan run|openal|directx|xna framework|gameinput/i,
    SHARED,
  ),
  program(
    'stay',
    /(graphics|chipset|audio|bluetooth|wireless|wi-?fi|network|ethernet|touchpad|usb|storage|display) driver|^nvidia (graphics|hd audio|physx|usb|virtual)|^amd (software|chipset|ryzen)|realtek|^intel\(r\)|intel® |chipset|rapid storage/i,
    DRIVER,
  ),
  program(
    'stay',
    /microsoft (edge$|edge update|update health|windows (update|sdk addon))|windows (driver package|pc health check|subsystem)/i,
    'Part of Windows.',
  ),
  program('stay', /^(git|node\.js|claude)( |$)/i, 'Claude Code and Workshop’s tools use this.'),

  // ---- programs most people can do without ----
  program('go', /adobe flash|shockwave/i, 'Flash stopped in 2020 and isn’t safe any more. Nothing on the web uses it.'),
  program('go', /silverlight/i, 'Silverlight stopped in 2021. Nothing on the web uses it.'),
  program('go', /^quicktime/i, 'QuickTime for Windows gets no more safety fixes. Newer players open the same files.'),
  program(
    'go',
    /webadvisor|security scan plus|safe ?web|online security extension/i,
    'An add-on that often comes along with another download. Windows and your browser already warn about bad sites.',
  ),
  program(
    'go',
    /toolbar|search (protect|manager)|browser assistant|web companion|onelaunch|wave browser/i,
    'A browser add-on that often comes along with another download, and can change your search page.',
  ),
  program(
    'go',
    /driver (booster|easy|updater|support|reviver|genius|restore|tonic)|driverpack|driverfix|snappy driver/i,
    'Windows Update already finds drivers for free. Wrong ones from other places can break things.',
  ),
  program(
    'go',
    /(pc|registry|system|ram|memory) ?(optimi[sz]er|cleaner|repair|fix(er)?|speed ?up|accelerate|booster|tune-?up|mechanic|reviver)|advanced systemcare|mycleanpc|tuneup utilities|cleanup premium|boostspeed|restoro|reimage|fortect|segurazo|bytefence/i,
    'Promises a faster PC. Windows has the parts that help built in, and these often slow it down or sell you something.',
  ),
  program(
    'go',
    /dropbox (\d+ ?gb|promotion)|wildtangent|^booking(\.com)?$|jumpstart|giftbox|games? (powered by|bundle)|^bing (bar|desktop)|^amazon (assistant|browser)/i,
    'An advert that some PC makers put on new PCs.',
  ),

  // ---- programs that depend on you ----
  program(
    'ask',
    /mcafee|norton|avast|avg |kaspersky|bitdefender|trend micro|eset|avira|webroot|total security|360 security/i,
    'An antivirus, often a trial that came with the PC. Keep it if you pay for it. If you remove it, Windows’ own antivirus takes over.',
  ),
  program(
    'ask',
    /armou?ry crate|myasus|asus (framework|update|aura)|msi (center|dragon|afterburner)|gigabyte|rgb fusion|aorus|icue|razer|steelseries|logitech|g hub|synapse|nzxt|aura sync|mystic light/i,
    'Controls lights, fans, or a mouse and keyboard. Your settings can go back to normal without it.',
  ),
  program(
    'ask',
    /(hp|dell|lenovo|acer|asus|samsung|msi) .*(support|assist|care|vantage|update|collection|experience|command|registration|documentation|audio switch|wolf|sure)|supportassist|vantage service/i,
    'From the maker of your PC. It finds updates for it, and sometimes shows adverts.',
  ),
  program(
    'ask',
    /geforce experience|nvidia app/i,
    'Finds graphics driver updates and records games. Your graphics card works without it.',
  ),
  program(
    'ask',
    /anti-?cheat|battleye|vanguard|faceit/i,
    'Some online games won’t start without this. If you remove it, they put it back.',
  ),
  program(
    'ask',
    /^microsoft onedrive/i,
    'Keeps your files online. Before removing it, make sure your files are on this PC and not only online.',
  ),
  program(
    'ask',
    /^java |java\(tm\)|\bjre\b|\bjdk\b|java.* development kit/i,
    'Some games and work programs need it. Old versions aren’t safe, so keep only the newest.',
  ),
  program(
    'ask',
    /^bonjour$|apple (software update|mobile device|application support)/i,
    'Came with something from Apple, like iTunes. It isn’t needed if you removed that.',
  ),
  program('ask', /ccleaner/i, 'Cleans up files. Windows has this built in, under Storage in Settings.'),
  program(
    'ask',
    /(genuine|creative cloud|acrobat|adobe) .*(service|update|helper|manager)/i,
    'Helps other programs from the same maker to update.',
  ),
  program('ask', /torrent/i, 'Downloads and shares files. The free versions often show adverts.'),
];

const fits = (rule, item) =>
  item.kind === 'app'
    ? rule.app?.test(item.package)
    : Boolean(rule.name && (rule.name.test(item.name) || (rule.maker && rule.maker.test(item.maker ?? ''))));

/** What to say about one thing: `{ say, what }`. */
export function judge(item) {
  if (item.kind === 'app' && (item.fixed || item.system)) return { say: 'stay', what: 'Part of Windows.' };
  const rule = RULES.find((r) => fits(r, item));
  if (rule) return { say: item.fixed ? 'stay' : rule.say, what: rule.what, ...(rule.called && { name: rule.called }) };
  return item.fixed ? { say: 'stay', what: 'Windows says it can’t be removed.' } : { say: 'unknown', what: '' };
}
