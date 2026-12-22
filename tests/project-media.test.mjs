import assert from 'node:assert/strict'
import test from 'node:test'
import { retireSampleMedia } from '../src/projectMedia.ts'

test('opening a legacy project retires bundled artwork without editing its text', () => {
  const chapters = [{ body: 'The file was /images/lin.webp' }]
  const project = {
    chapters,
    cover: '/images/harbor.webp',
    people: ['lin', 'shen', 'xu'].map((name) => ({ name, avatar: '/images/' + name + '.webp' })),
    places: [{ name: 'North Cape', image: '/images/lighthouse.webp' }],
    atlas: { base: '/images/harbor.webp', entries: [{ picture: '/images/shen.webp' }] },
    panelImages: [{ data: '/images/lin.webp' }, { data: 'data:image/png;base64,AAA=' }],
  }
  retireSampleMedia(project)
  retireSampleMedia(project)
  assert.equal(project.chapters, chapters)
  assert.equal(chapters[0].body, 'The file was /images/lin.webp')
  assert.equal(project.cover, undefined)
  assert.deepEqual(project.people, [{ name: 'lin' }, { name: 'shen' }, { name: 'xu' }])
  assert.deepEqual(project.places, [{ name: 'North Cape' }])
  assert.deepEqual(project.atlas, { entries: [{}] })
  assert.deepEqual(project.panelImages, [{ data: 'data:image/png;base64,AAA=' }])
})

test('uploads and unrelated files keep their original references', () => {
  const panelImages = [{ data: 'data:image/png;base64,AAA=' }]
  const project = {
    cover: '/images/harbor-custom.webp',
    people: [{ avatar: 'data:image/webp;base64,AAA=' }, { avatar: 'https://example.org/images/lin.webp' }],
    places: [{ image: '/images/port.webp' }],
    panelImages,
  }
  const original = structuredClone(project)
  retireSampleMedia(project)
  assert.deepEqual(project, original)
  assert.equal(project.panelImages, panelImages)
})
