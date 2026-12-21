import { example } from '../../src/example'
import { loadAll, saveProject } from '../../src/storage'

// Keep the real map geometry and chapter references. Replace the sample prose,
// including the exact excerpts that the editor follows back to a chapter.
const passage = `By the time the ferry tied up, the fog had swallowed half the pier.
Lin stood at the rail and waited for the white tower to appear. Seven years away, and she could still have drawn the shape of North Cape with her eyes closed.
In her coat pocket, a corner of the envelope had worn through the lining. There was no signature. Just a single line in blue-black ink.
“Come home before the light goes out.”
A man on the quay was mending a net. Behind him the grocer lifted the first shutter of the morning and a square of warm light fell across the cobbles.
“Lin.”
She knew the voice before she saw him. Shen stood at the far end of the gangway in a navy coat worn nearly white at the cuffs. A little brass lantern swung from his hand.
“How did you know which boat I’d be on?”
He ran his thumb along a nick in the lantern, as though it marked a depth on a chart.
“I was asked to give you this.”
A brass key dropped into her palm. A strand of faded red thread was still looped around its teeth. Her father used to hang that key beneath the blue window in the attic.
She looked up. For a moment a thin beam of light hung over the water. Then the fog closed around it.
It was only then that she remembered what had troubled her about the envelope. The postmark was dated tomorrow.`
const titles = [
  'The Letter',
  'Last Ferry',
  'Landfall',
  'Homecoming',
  'The Salt Inn',
  'North Cape',
  'Low Tide',
  'The Lost Chart',
]
const pages = [
  'Just before closing, Lin found a letter addressed to her between the damp pages of a ship’s log. A gull carrying the moon was drawn on the flap.',
  'There was no clock in the ticket office. The man behind the glass accepted a ticket that had expired seven years ago.',
  'On the flyleaf she found a note in her father’s hand. “Look for the steps at low tide.”',
  passage,
  'Aunt May slipped a wooden tag off its hook. “I changed the sheets in your old room this morning.”',
  'The path to the lighthouse was longer than she remembered.',
  'Before dawn, a flight of stone steps rose from the sea.',
  'On the attic wall hung an unfinished chart. Lin touched the coastline. Blue paint came away on her finger.',
]
const labels = [
  'Alderreach',
  'Dawnland',
  'Southmere',
  'Mistfell',
  'Farhaven',
  'Frostholm',
  'Stillwater Sea',
  'Tidemarch Ocean',
  'Westwind Ocean',
  'Dusk Sea',
  'Sea of Glass',
  'Mist Harbor',
  'Elm Vale',
  'Gale Ridge',
  'Iris Strait',
  'Polar Reach',
  'Westfold',
  'Jade Bay',
  'Clearwater',
  'South Range',
  'Crescent Bay',
  'Clearwater',
  'River Beck',
  'Still River',
  'Tin Creek',
  'White Fir',
  'Bell Isle',
  'Echo Peak',
  'West Pier',
  'Old Port',
  'Beacon Road',
  'North Shore',
  'Old Customs House',
  'Shipyard',
  'Bookshop',
  'Maple Port',
  'Pine Bay',
  'Northwatch',
  'Heron',
  'Lakemere',
  'Red River',
  'High Tor',
  'Whitestone',
  'Thornfort',
  'Reed Ferry',
  'White Sail',
  'South Reef',
  'Windward',
  'Gull Crossing',
  'Mist Harbor',
  'Coast Road',
  'North Cape',
  'Spruce Wood',
  'North Beck',
  'New Quay',
  'Tower Road',
  'Customs House',
  'East Wharf',
]
export async function seed() {
  const db = await loadAll()
  if (db.projects.length) throw Error('The screenshot profile must be empty')
  const book = example()
  book.name = 'Tidemarch'
  book.books[0].title = 'Mist Harbor'
  book.atlas!.planet!.name = 'Pelagos'
  const features = book.atlas!.paths.filter((x) => x.label)
  if (features.length !== labels.length) throw Error('Update the English map labels')
  features.forEach((x, i) => {
    x.label = labels[i]
  })
  book.chapters.forEach((c, i) => {
    c.title = titles[i]
    c.volume = i < 6 ? 'The Return' : 'The Chart'
    c.text = pages[i]
    c.outline = i === 3 ? 'Lin comes home to Mist Harbor. Shen gives her the key to the attic.' : ''
    c.time = 'October ' + (i + 1)
  })
  const people = [
    [
      'Lin Wei',
      'Book restorer',
      'After seven years away, Lin returns to Mist Harbor with an unsigned letter and a ferry ticket that should have expired.',
    ],
    [
      'Shen Yu',
      'Lightkeeper',
      'The last keeper of North Cape winds his pocket watch every evening, though the hands have been stuck at 4:17 for years.',
    ],
    [
      'Aunt May',
      'Innkeeper',
      'From her kitchen at the Salt Inn, May can see the whole pier. She remembers everyone who has ever missed the last ferry.',
    ],
  ]
  book.people.forEach((p, i) => {
    const [name, role, bio] = people[i]
    Object.assign(p, { name, role, bio, aliases: '', profile: [] })
  })
  book.places.forEach((p, i) => {
    p.name = ['Mist Harbor', 'North Cape Light', 'The Salt Inn'][i]
    p.bio = [
      'The last ferry leaves before sunset.',
      'A white lighthouse on a solitary cliff.',
      'The upstairs room faces the lighthouse.',
    ][i]
  })
  book.relations.forEach((r, i) => {
    r.label = i ? 'Family friend' : 'Childhood friends'
  })
  const events = [
    ['An unsigned letter', 'Goal', 'Find the sender', 'a letter addressed to her'],
    ['A key changes hands', 'Keepsake', 'Brass key', 'A brass key dropped into her palm'],
    ['A chart in the attic', 'Keepsake', 'Unfinished chart', 'an unfinished chart'],
  ]
  book.events.forEach((e, i) => {
    ;[e.title, e.field, e.value, e.quote] = events[i]
  })
  book.events.push({
    id: 'lamp',
    title: 'Shen waits on the pier',
    personId: 'b',
    chapterId: 'ch4',
    field: 'Location',
    value: 'Mist Harbor',
    quote: 'Shen stood at the far end of the gangway',
  })
  book.clues.forEach((c, i) => {
    c.title = i ? 'Tomorrow’s postmark' : 'The unsigned letter'
    c.quote = i ? 'The postmark was dated tomorrow' : 'a letter addressed to her'
    c.note = i
      ? 'The first sign that the dates are wrong.'
      : 'Why is the gull from the ship’s log on the envelope?'
  })
  await saveProject(book, db.rev)
  localStorage.setItem('ocera:locale', 'en')
  localStorage.setItem('ocera:style', JSON.stringify({ dark: false }))
}
