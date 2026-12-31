// Rebuild the generated docs: demo report, prompt list and README figures.
import {writeFileSync} from 'node:fs'
import {makeDemo} from '../dist/mock.mjs'
import {report} from '../dist/report.mjs'
import {promptDoc} from '../dist/prompts.mjs'

writeFileSync(new URL('../docs/prompts.md',import.meta.url),promptDoc())

const c=makeDemo()
writeFileSync(new URL('../docs/demo-report.md',import.meta.url),report(c))
await import('./figures.mjs')
