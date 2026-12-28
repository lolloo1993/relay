# Testing Relay with your gear

Work through **A**, then **B**. Your friend does **C**. Do **D** together.
Menu names for the Digitakt come from its OS 1.54 manual; older versions may differ slightly.

## Once, before you start

1. Double-click **Start Relay.bat**. A black window opens (leave it open) and Relay appears in your browser. Use **Edge or Chrome**.
2. Allow **microphone** and **MIDI** when asked. "Microphone" covers USB audio inputs too.
3. Close Overbridge, Elektron Transfer and any DAW. On Windows a MIDI port can often be used by only one program.
4. In Windows Sound settings, open your gear's recording device: turn **audio enhancements off** and set the format to **48000 Hz** if offered.
5. In Relay, click **⚙ Gear** and type **your name**. The same button changes devices at any time; run the timing check again after a change.

---

## A. Digitakt only

**Cables:** one USB cable to the laptop. Headphones in the Digitakt.

**Digitakt settings**

| Menu | Setting |
|---|---|
| SETTINGS > SYSTEM > USB CONFIG | **USB AUDIO/MIDI** |
| SETTINGS > MIDI CONFIG > PORT CONFIG | INPUT FROM **USB**, OUTPUT TO **USB**, RECEIVE NOTES **on** |
| SETTINGS > MIDI CONFIG > SYNC | CLOCK RECEIVE **off**, TRANSPORT RECEIVE **on**, TRANSPORT SEND **on**, CLOCK SEND off |
| SETTINGS > MIDI CONFIG > CHANNELS | TRACK 1 on channel **1** (default) |
| Tempo | The same BPM as in Relay (Relay sends no MIDI clock) |
| SETTINGS > AUDIO ROUTING | INT TO MAIN **ON**; USB TO MAIN sets how loud Relay is |

Make track 1 the active track and put a short kick on it.

| # | Do | You should see / hear | OK? |
|---|---|---|---|
| A1 | Setup > quick pick **Digitakt** | "Digitakt selected". Sound in and out show the Digitakt, its MIDI port is ticked | |
| A2 | Hit a trig key | The green level bar moves | |
| A3 | Stop the sequencer, **Run check** | "Timing measured: … ms" and "not leaking". Write the number down: ___ ms | |
| A4 | Done. Set BPM 100, press **Space** | Digitakt starts, at 100 BPM. Space again stops it | |
| A5 | Press **PLAY** on the Digitakt, then **STOP** | Relay starts and stops with it | |
| A6 | Program a kick on every beat. Press **R**, let it run 4 bars, press **Space** | 4-beat count-in, then Digitakt starts by itself. A new track with hits on the beats | |
| A7 | **The timing test.** Set **Play starts: Relay**, **Click on**, press Space | Recorded kick and click land together, no "flam". If not, type a value in **nudge** (negative = earlier) and note it: ___ ms | |
| A8 | **Play starts: Both**. Drag over bars 1–4 on the ruler. Press **R** | Records exactly 4 bars and stops by itself | |
| A9 | Change to a hi-hat pattern, press **R** again | You hear the earlier take while recording | |
| A10 | Press **S** (solo) on the new take, Play starts: Relay, Space | Only hi-hats. Hearing the kick means the output leaks into the recording | |
| A11 | Try mute, volume, delete + **Undo**, **Loop** on/off, **Export WAV**, **Export MP3** | All behave | |
| A12 | **Save**, then **New**, then **Open** the saved file | Same tracks come back | |
| A13 | **Rec on Play** on, loop bars 1–4, press **PLAY on the Digitakt** | Recording starts at once, ends after 4 bars, Digitakt stops | |
| A14 | **The timing test for A13.** Loop off, Play starts: Relay, Click on, solo that take, Space | Kick and click together. If this take is off but A7 was not, note by how much: ___ ms | |
| A15 | Rec on Play off, press PLAY on the Digitakt | Tracks play, nothing is recorded | |
| A16 | Drag an MP3 onto the window, set the BPM to its tempo, drag it so its first beat sits on a bar line | A blue "reference" track that plays in time with the Digitakt | |

---

## B. Digitakt + EP-136

**Cables: three, and all are needed**
1. Digitakt audio out (headphone or main outs) into an EP-136 input. You need a 6.35 mm to 3.5 mm cable or adapter.
2. EP-136 USB to the laptop. This carries the **sound**.
3. **Digitakt USB to the laptop as well.** This carries Play, Stop and the test note. The EP-136 cannot pass these on to the Digitakt.

**Digitakt:** change USB CONFIG to **USB MIDI**. Keep the MIDI settings from A.

| # | Do | You should see / hear | OK? |
|---|---|---|---|
| B0 | Click **⚙ Gear** and look under MIDI | A **Digitakt** entry is listed and ticked. If only EP-136 is there, cable 3 is missing | |
| B1 | Setup > quick pick **Digitakt + EP-136** | Sound in = EP-136, MIDI = Digitakt. Write down the exact device names | |
| B2 | Push up the fader of the Digitakt's EP-136 channel, then play the Digitakt | Level bar moves and follows the fader. Hearing it in cue headphones is not enough: they play a channel even with the fader down, and USB carries only what reaches the main mix | |
| B3 | **Sound out = the laptop speakers**, headphones in the laptop, **Run check** | "Timing measured" and "not leaking" | |
| B4 | Repeat A4, A5, A6, A7 | Same results. Timing number: ___ ms | |
| B5 | Record 4 bars while moving an EP-136 filter or effect | The effect is in the recorded take | |
| B6 | Repeat A9 and A10 | The new take contains only what you just played | |

**Never play Relay into the EP-136.** Whatever the computer sends it comes straight back on the channels Relay records (measured on your unit). Windows may use the EP-136 as its speaker: that is why "Computer default" is not safe here. For other sounds too, choose the laptop speakers in Windows Settings > System > Sound > Output.

If you want your gear and the backing tracks in the same headphones, tick **Hear the input through Relay**. You hear your gear slightly late that way; recordings are still shifted into place.

**Effects:** the EP-136 works out its own tempo. If an effect sounds off the beat, press SELECT + CUE and set the tempo to your BPM.

---

## C. Friend: Minilogue XD

The Minilogue XD sends **no sound over USB**, only MIDI.

**Cables**
- Synth outputs into the audio interface (both, or just L/MONO into input 1).
- Synth USB to the computer. On Windows, install Korg's **USB-MIDI driver**.
- Headphones on the interface.

**Synth (GLOBAL mode):** MIDI Route **USB+MIDI**, Clock Source **Internal**, receive transport **On**, global channel **1**, and the tempo set to the BPM in Relay. Names may differ slightly by firmware.

| # | Do | You should see / hear | OK? |
|---|---|---|---|
| C1 | Setup > quick pick **Minilogue XD** | The synth's MIDI port is ticked (if two are listed, keep **SOUND**) | |
| C2 | Choose the interface as **Sound in** and **Sound out**. One cable only: Channels = **Input 1 only** | Level bar moves when playing | |
| C3 | Turn on the interface's direct monitoring; leave "Hear the input through Relay" off | You hear the synth without delay | |
| C4 | Choose a patch with a sharp attack, **Run check** | Timing measured, not leaking | |
| C5 | Start the synth's arpeggiator or sequencer, press Space in Relay | It starts and stops with Relay, at the tempo you set | |
| C6 | Press **R**, play along to the click | Take appears and sits on the grid when played back | |

---

## D. Passing it back and forth

1. You record a loop at a fixed BPM, **Save**, send the `.relay` file (WeTransfer, Drive…).
2. Friend presses **Open**. Your tracks appear, BPM included. They set their synth to that BPM.
3. Friend records, **Save**, sends it back.
4. You **Open** it: "Added 1 new track". Your own volume and mute settings stay.

## If something goes wrong

| Problem | Try |
|---|---|
| Gear not in the lists | Check the USB mode, replug, reload the page |
| MIDI port listed but gear does not start | Close other music software; check TRANSPORT RECEIVE and INPUT FROM; "Play starts" must be Both or Instrument |
| Test note not heard | RECEIVE NOTES on; track 1 active; turn it up; check the channel |
| Take is silent | Watch the level bar in Setup; check Channels |
| Take is always late or early by the same amount | Run the check again, or edit **Timing correction** in Setup |
| Gear drifts away from the tracks | Its tempo must equal Relay's BPM; CLOCK RECEIVE off |
| Crackles | Close other apps, plug the laptop into power, avoid USB hubs |

**When reporting a problem**, send me: the step number, the status line text, what you saw, and a screenshot of Setup.
