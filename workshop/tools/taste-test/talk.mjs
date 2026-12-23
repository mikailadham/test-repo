/** The replies people choose between. Each pair says the same thing and differs in one way only.
 *  A list is `{ list: [...] }`, or `{ steps: [...] }` when it is numbered. */
export const TALK = {
  stutter: {
    ask: 'The video at the top of my site stutters on my phone.',
    short: [
      'The file is too big for a phone. Export it again at 720p, around 2 MB, and it’ll run smoothly. Want the settings?',
    ],
    full: [
      'The video is 1080p and about 14 MB, so a phone has a lot to download and unpack at once. That’s why it stutters there and not on your PC.',
      {
        list: [
          'Export it again at 720p, around 2 MB.',
          'Send phones that version and keep the big one for desktops.',
          'Show a still picture while it loads.',
        ],
      },
      'The first one fixes most of it. Want the settings?',
    ],
  },
  easing: {
    ask: 'What does ease-out mean?',
    short: ['It starts fast and slows down at the end. Use it for things that come onto the screen.'],
    full: [
      'Ease-out means something starts fast and slows down before it stops, like a car braking gently. It makes things feel like they’ve arrived.',
      'Ease-in is the opposite. It starts slowly and speeds up, which suits things leaving the screen.',
      'A good habit is ease-out for coming in, ease-in for going out, and both together for moving across.',
    ],
  },
  export: {
    ask: 'Which format should I export my edit in?',
    short: ['MP4, 1080 by 1920, at the frame rate you filmed in. That works everywhere.'],
    full: [
      'MP4 with H.264, at 1080 by 1920. Every phone and app can play it.',
      'Keep the frame rate you filmed in. Dropping from 60 to 30 can make fast pans look rough. Going bigger than 1080 rarely helps, because most apps shrink it again.',
      'Save a second copy at the best quality you can, so you can re-cut it later.',
    ],
  },
  meet: {
    ask: 'Make me a page for our car meet.',
    asks: [
      'Before I build it, three quick things:',
      {
        steps: [
          'When and where is it?',
          'Do you have photos, or should I design without them?',
          'Do people sign up, or just turn up?',
        ],
      },
      'A few words each is plenty. Then I’ll start.',
    ],
    starts: [
      'Here’s a first version. I guessed three things:',
      {
        steps: [
          'It’s one page with the date, the place and a map.',
          'There are no photos, so big type carries it.',
          'People just turn up, with no sign-up.',
        ],
      },
      'Tell me what’s wrong and I’ll change it.',
    ],
  },
  trim: {
    ask: 'Cut my 40 second clip down.',
    asks: [
      'Sure. Three things first:',
      {
        steps: [
          'How long should it be?',
          'Is there a moment that has to stay in?',
          'Should the cuts follow the music?',
        ],
      },
      'Then I’ll cut it the way you want.',
    ],
    starts: [
      'Done. It’s 14 seconds now:',
      {
        steps: ['I kept the pull-away and the tunnel.', 'I cut on the beat.', 'I dropped the parked shots.'],
      },
      'If something you love is gone, tell me and I’ll put it back.',
    ],
  },
  portfolio: {
    ask: 'I need a portfolio site.',
    asks: [
      'Good. Tell me three things first:',
      {
        steps: [
          'Who should it impress?',
          'Which three projects go at the top?',
          'Is there a site you like the feel of?',
        ],
      },
      'I’ll show you one idea before I build the rest.',
    ],
    starts: [
      'I’ve started. So far it has:',
      {
        steps: [
          'A full-screen video at the top.',
          'Three projects, with room for more.',
          'A short about page and a contact link.',
        ],
      },
      'The projects are stand-ins. Send me yours and I’ll swap them in.',
    ],
  },
  menu: {
    ask: 'The menu on my site is broken on phones.',
    mate: [
      'Ah, got it. The menu was sitting right on top of everything, so you couldn’t tap a thing. Sneaky one.',
      'All sorted now. Give it a go on your phone and shout if it’s still being weird.',
    ],
    plain: [
      'The menu was covering the page, so nothing under it could be tapped.',
      'I’ve fixed it. Check it on your phone and tell me if anything is still wrong.',
    ],
  },
  blurry: {
    ask: 'Why are my photos blurry on the site?',
    mate: [
      'Ha, yeah, they’re tiny! They were saved at 600 pixels and we’re stretching them right across the screen. No wonder.',
      'Chuck me the originals and I’ll get them lovely and sharp.',
    ],
    plain: [
      'They were saved at 600 pixels wide and are being stretched across the whole screen.',
      'Send me the originals and I’ll replace them with sharp ones.',
    ],
  },
  intro: {
    ask: 'Write me a first line for my site.',
    mate: [
      'Ooh, fun. How about: “I build sites that move and edit cars that fly.”',
      'If that’s a bit much, no stress. I’ve got calmer ones up my sleeve.',
    ],
    plain: [
      'Here’s one: “I build sites that move and edit cars that fly.”',
      'If that’s too much, I can write a calmer one.',
    ],
  },
};
