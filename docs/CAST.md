# The regulars: one cast for both halves

The owner wants more bots, drawn portraits and Turkish voices. All bots come from one cast of seventeen people (and a cat) who belong to this coffeehouse. They sit at the arcade tables and play Klasik. Invented characters only; no real person, no name of a player.

## 1. Who

| id | Name | Short | Klasik | Who they are | Plays | Drinks |
|---|---|---|---|---|---|---|
| `tekir` | Tekir | Tekir | ~200 | The coffeehouse cat, a stout tabby who sleeps on the board. Only meows; the text adds what it means. | walks somewhere, likes to push things off the table | su |
| `cirak` | Çırak Tufan | Tufan | ~400 | Apprentice, 17, thin moustache, tray in hand, amazed by his own luck. | eager, hangs pieces | cay |
| `simitci` | Simitçi Cemal | Cemal | ~600 | Simit seller, 50s, round, flat cap, sings his sentences. | grabs what is free | oralet |
| `taksici` | Taksici Rıza | Rıza | ~800 | Taxi driver, 40s, moustache, checked shirt, always in a hurry. | fast, attacks early, takes every bait | cay |
| `bakkal` | Bakkal Naciye | Naciye | ~1000 | Grocer, 60s, reading glasses on a chain, keeps accounts of everything. | counts material, trades when ahead | cay |
| `berber` | Berber Nuri | Nuri | ~1200 | Barber, 50s, perfect grey hair, comb in the pocket, gossips. | solid, sees one move ahead | kahve |
| `balikci` | Balıkçı Dursun | Dursun | ~1400 | Fisherman from the Black Sea coast, 60s, blue wool cap, patient, laughs loudly. | waits, then strikes | cay |
| `emekli` | Emekli Hikmet | Hikmet | ~1600 | Retired clerk, 70s, cardigan, newspaper, same table for forty years. | patient, gives nothing away | kahve |
| `terzi` | Terzi Sevim | Sevim | ~1800 | Tailor, 50s, tape measure round the neck, precise, elegant. | neat positions, small advantages | salep |
| `ogretmen` | Öğretmen Perihan | Perihan | ~2000 | Maths teacher, 40s, short hair, red pen, tournament player. | punishes mistakes, friendly about it | cay |
| `hakim` | Hâkim Turgut | Turgut | ~2300 | Retired judge, 70s, white beard, bow tie, speaks in verdicts. | strategic, relentless | kahve |
| `kahveci` | Kahveci Nazmi | Nazmi | full strength | The owner, 60s, big moustache, apron, has seen every game ever played here. | plays the engine's move | kahve |
| `kalfa` | Kalfa Selim | Selim | arcade | Journeyman, 30, sure of himself, generous. | attacks, treats people | cay |
| `usta` | Usta Rasim | Rasim | arcade | Master craftsman, 60s, few dry words. | careful king, long plans | cay |
| `ocakci` | Ocakçı Zeynel | Zeynel | arcade | Man at the stove, 50s, sleeves rolled up, everything is tea to him. | steady, defends | cay |
| `garson` | Garson Melike | Melike | arcade | Waitress, 25, quick, witty, carries six glasses at once. | quick, opportunist | limonata |
| `dayi` | Dayı Kadir | Kadir | arcade | Everybody's uncle, 65, prayer beads, stories from the old days. | moody, goes for whoever attacked him last | kahve |

## 2. Where they appear

- **Klasik:** the twelve with a strength, weakest first, as a ladder one can climb: the ones already beaten carry a small sign, the next one is suggested. Portrait next to the clock during the game, with speech bubbles.
- **Arcade:** all seventeen. "Bot" on an empty chair seats someone who is not there yet; tapping a seated bot opens the cast to choose from. Their style changes the weights of the arcade bot a little (attack, caution, greed, revenge), their strength stays that of a casual friend; the pace setting applies as before. Portrait on name tile, bubble and result.
- **Names:** short name on tiles and in the list of moves, full name where there is room. Correct suffixes through `ek.ts`.

## 3. Portraits

One style for all, the owner's choice: a polished modern 2D cartoon, like the opponents on chess.com. Clean bold shapes, big expressive eyes, large head on small shoulders, flat colours with one soft shadow, one or two unmistakable attributes, readable at 64 px. Plain deep green background (`#0E4B3A`) with a lighter circle behind the head. No text, no logos, nobody famous, no existing cartoon character. Square, master 1024 px, delivered as WebP 512 and 128 px in `client/public/kadro/<id>.webp` and `<id>-kucuk.webp`. A second picture `<id>-yenildi.webp` (just lost, in character, taking it well) for the result screen.

**In the arcade the pictures are part of the table,** not only of a menu: on the name tile in the rail and in the waiting room, on the speech bubble, on the result, and at the table itself as a small round brass-framed picture next to the drink of that seat, in 3D and on the light table, facing the viewer, never over the board.

## 4. Voices

- Fixed sentences, recorded once with ElevenLabs and shipped as files; nothing is generated while playing, no key on the server or in the repo.
- A spoken line contains no player name and no variable. Text and voice are always the same words.
- Each character has a voice of its own that fits age and temper, native Turkish, natural speed, no announcer tone. Tekir has cat sounds.
- About twenty lines each: greeting, I captured something big, something of mine was captured, check, mate, castling, you think for a long time, your good move, your blunder (Klasik only, never telling what the blunder was), draw, I win, I lose, being ordered a drink. At least two for the frequent moments, so that nobody repeats himself within a game.
- Short: at most about 60 characters, 1 to 4 seconds. Never mean, no swearing, no dialect jokes at someone's expense.
- MP3, mono, about 64 kbit/s, equal loudness, silence trimmed: `client/public/ses/<id>/<line>.mp3`. Loaded only for the bots at the table.
- **Manners:** at most one voice at a time and about one line in 25 seconds, never over the turn chime, never in the last ten seconds of anybody's clock, not while someone else's line is running. "Bot sesleri" can be switched off separately from the other sounds and is remembered; the bubble stays.

## 5. Files

`shared/cast.ts` holds the cast and all lines (id, moment, text) as the single source for bubbles, voices and tests. `scripts/voices.mjs` makes the recordings from it: it reads the key from the environment, records only what is missing or changed, and writes a manifest with text, voice and duration.

## 6. The players have a face too

The owner's wish: he and his friends each choose a character of their own, and that character stands for them everywhere.

- **Twelve to choose from,** made only for people, in the same cartoon style, but on a brass-coloured background (`#D9A441`), so that one sees at a glance who is human: `astronot`, `korsan`, `dedektif`, `ninja`, `sovalye`, `buyucu`, `robot`, `rockci`, `asci`, `kaptan`, `baykus`, `panda`. They have no names of their own and no voice; they carry the player's name.
- **Where:** everywhere a bot's portrait appears: name tiles on login, doors, lobby and rack, waiting room, player rail, bubbles and chat, at the table beside the drink, result and tea debt notebook, next to the clock and in the lists of Klasik.
- **Choosing:** the first time after login, as a friendly question that can be skipped, and at any time by tapping one's own tile. A character belongs to one person at a time; those already taken show whose they are. Without a choice, the initial on a disc in the player's colour, as today.
- **Stored** on the server with the player, so that it is the same on every device and everybody sees changes at once: lobby message `{ t: 'face', id | null }`, `face` in the player entries of lobby, room and classic views, `GET /api/me`. The names stay out of it: a face is an id from the list, nothing can be uploaded.
- Files like the cast: `client/public/kadro/oyuncu-<id>.webp` and `-kucuk.webp`.
