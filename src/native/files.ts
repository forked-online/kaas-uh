import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

/** Hands a file to Android's share sheet (Drive, Files, email). Resolves false if cancelled. */
export async function shareFile(name: string, text: string, type: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(new Blob([text], { type }))
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    URL.revokeObjectURL(url)
    return true
  }
  const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 })
  try {
    await Share.share({ title: name, files: [uri] })
    return true
  } catch (cause) {
    if (cause instanceof Error && /cancel/i.test(cause.message)) return false
    throw cause
  }
}

/** Deleting right after sharing could race the receiving app, so old exports are cleared here. */
export async function clearOldExports() {
  if (!Capacitor.isNativePlatform()) return
  const { files } = await Filesystem.readdir({ path: '', directory: Directory.Cache })
  await Promise.all(files.filter((f) => f.name.startsWith('kaasu-')).map((f) => Filesystem.deleteFile({ path: f.name, directory: Directory.Cache })))
}

export async function shareText(text: string) {
  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({ text })
    } catch (cause) {
      if (!(cause instanceof Error && /cancel/i.test(cause.message))) throw cause
    }
    return
  }
  await navigator.clipboard.writeText(text)
}
