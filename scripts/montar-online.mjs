// Monta a página única para publicar no claude.ai a partir de dist-online/.
// Saída: publicar-online/sistema.html (+ logos ao lado).
import fs from 'node:fs'
import path from 'node:path'

const dist = 'dist-online'
const out = 'publicar-online'
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out)
const arquivos = fs.readdirSync(path.join(dist, 'assets'))
const js = arquivos.filter((f) => f.endsWith('.js'))
const css = arquivos.filter((f) => f.endsWith('.css'))
if (js.length !== 1) throw new Error('Esperava 1 arquivo de script, achei ' + js.length)
const codigo = fs.readFileSync(path.join(dist, 'assets', js[0]), 'utf8').replace(/<\/script/gi, '<\/script').replace(/<!--/g, '<\!--')
const estilo = css.map((f) => fs.readFileSync(path.join(dist, 'assets', f), 'utf8')).join('\n')
const pagina = `<title>Devoluções e Assistência</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Source+Sans+3:wght@400;500;600;700&family=Outfit:wght@600;700&display=swap">
<style>
${estilo}
</style>
<div id="root"></div>
<script type="module">
${codigo}
</script>
`
fs.writeFileSync(path.join(out, 'sistema.html'), pagina)
for (const f of ['logo.png', 'logo-horizontal.png']) fs.copyFileSync(path.join('public', f), path.join(out, f))
console.log('ok', (pagina.length / 1024).toFixed(0) + ' KB')
