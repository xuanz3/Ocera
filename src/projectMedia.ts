import type { Project } from './types.ts'

// Earlier libraries, backups and peers can refer to these bundled files.
// Resolve them only after decoding. Never match uploaded data or arbitrary URLs.
const retired = /^\/images\/(?:harbor|lighthouse|lin|shen|xu)\.webp$/
function bundled(value?: string) {
  return !!value && value.startsWith('/images/') && retired.test(value)
}

// Keep object identity for peer revision checks. No chapter reads or writes.
export function retireSampleMedia(project: Project) {
  if (bundled(project.cover)) delete project.cover
  for (const person of project.people) if (bundled(person.avatar)) delete person.avatar
  for (const place of project.places) if (bundled(place.image)) delete place.image
  if (project.atlas) {
    if (bundled(project.atlas.base)) delete project.atlas.base
    for (const record of project.atlas.entries) if (bundled(record.picture)) delete record.picture
  }
  if (project.panelImages?.some(({ data }) => bundled(data)))
    project.panelImages = project.panelImages.filter(({ data }) => !bundled(data))
}
