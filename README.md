# Relay

Make music together by taking turns. Record layers from your synth or groovebox, send one file, and your friend plays it as a backing track with their gear set to the same tempo, then records on top.

Everything stays on your computer. Nothing is uploaded.

## You need

- **Edge or Chrome** on Windows or Mac.
- Your gear connected by USB for MIDI (Play and Stop). Relay sends no MIDI clock: **set your gear to the BPM shown in Relay**.
- A way to get its sound in: USB audio (Digitakt, EP-136) or an audio interface (Minilogue XD and other synths without USB audio).

## Use it

1. Click **⚙ Gear**, pick your devices (or a quick pick) and run the **timing check** once per session. A mixer such as the EP-136 carries sound only: the instrument needs its own USB (MIDI) cable for Play and Stop. Do not play Relay into the EP-136 (it records whatever the computer sends it): listen on the laptop instead.
2. Set the **BPM** before the first take. Takes do not stretch later.
3. Press **R** to record: one bar of count-in, then your gear starts. With a loop set, exactly one pass is recorded.
4. **Save** and send the `.relay` file. When your friend's version comes back, **Open** it: their new tracks are added to yours.

## Record when you press Play

Switch **Rec on Play** on and every Play records, so you can start a take without touching the computer:

- **Play on your gear:** recording starts at once, with no count-in. Stop on the gear ends the take.
- **▶ or Space in Relay:** same as pressing R, with the count-in.

It stays on until you switch it off, so switch it off before you only want to listen.

## Reference tracks

Drop an audio file (WAV, MP3, FLAC, OGG, M4A) anywhere on the window, or pick it with **Open**. It lands at the start marker (the small white flag on the bar numbers).

- Drag its waveform to line it up. It snaps to bar lines; use **nudge** for milliseconds.
- It does not stretch: set the BPM, here and on your gear, to the file's tempo.
- It is saved inside the `.relay` file, so your friend gets it too. Mute it before **Export WAV** or **Export MP3** if you do not want it in the mix.

## Edit and arrange

- **Click** a clip to select it, **drag** to move it (hold Alt to move freely).
- **S** cuts at the dotted line where you clicked, **D** duplicates, **Del** deletes, **Ctrl+Z** undoes. The same buttons appear at the bottom.
- **Sections:** click a bar in the top row and type a name. Clear the name to remove it.
- The coloured square sets a track's colour; drag **⠿** to reorder tracks.
- When you open your friend's file, only their **new tracks** and section names are added. Their edits to tracks you already have are not.

## Export the mix

**Export WAV** keeps full quality. **Export MP3** (192 kbit/s) makes a file about an eighth of the size, for sending around. Both contain what you hear: muted tracks are left out.

## Keys

| Key | Does |
|---|---|
| Space | Play / stop |
| R | Record / stop |
| A | Rec on Play on / off |
| L | Loop on / off |
| C | Click on / off |
| Home | Back to bar 1 |

Click a bar number to start from there. Drag across bars to loop them.

## Good to know

- **Play starts** chooses what Play and Stop drive: **Both**, **Relay** (tracks only) or **Instrument** (Digitakt or Minilogue only, tracks silent). To start and record, press **R** or switch **Rec on Play** on.
- Patterns restart from step 1 when you press Play, so start from the bar where your pattern should begin, and make loops a multiple of the pattern length.
- Opening your friend's file only adds tracks. Deleting a track on one side does not delete it on the other.
- The browser keeps your current jam between visits, but **Save** a file for anything you care about.

Gear settings and test checklists: [TESTING.md](TESTING.md).

MP3 export uses [lamejs](https://github.com/zhuker/lamejs) (LGPL), see [js/vendor/NOTICE.txt](js/vendor/NOTICE.txt).
