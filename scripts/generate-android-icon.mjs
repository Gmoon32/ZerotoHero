import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const root = new URL('../', import.meta.url)
const logo = readFileSync(new URL('packages/ui/src/LemonLogo.tsx', root), 'utf8')
const paths = [...logo.matchAll(/<path d="([^"]+)"/g)].map(m => `<path android:fillColor="#795943" android:pathData="${m[1]}"/>`).join('\n')
if (!paths) throw new Error('Missing existing LemonLogo paths')
const res = new URL('apps/mobile/android/app/src/main/res/', root)
const vector = content => `<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">${content}</vector>\n`
const icon = `<group android:translateX="22" android:translateY="22" android:scaleX="0.125" android:scaleY="0.125">${paths}</group>`
writeFileSync(new URL('drawable/zth_launcher_foreground.xml', res), vector(icon))
mkdirSync(fileURLToPath(new URL('mipmap-anydpi/', res)), {recursive:true})
for (const name of ['ic_launcher', 'ic_launcher_round']) {
  writeFileSync(new URL(`mipmap-anydpi/${name}.xml`, res), vector(`<path android:fillColor="#F6F1EA" android:pathData="M0,0h108v108h-108z"/>${icon}`))
  writeFileSync(new URL(`mipmap-anydpi-v26/${name}.xml`, res), '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/ic_launcher_background"/><foreground android:drawable="@drawable/zth_launcher_foreground"/><monochrome android:drawable="@drawable/zth_launcher_foreground"/></adaptive-icon>\n')
}
writeFileSync(new URL('values/ic_launcher_background.xml', res), '<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="ic_launcher_background">#F6F1EA</color></resources>\n')
console.log('Android launcher vectors generated from the existing LemonLogo')
