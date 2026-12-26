import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { isNativeAndroid } from './platform';

/**
 * Pick or capture a paper photo using the native Android Camera / Photo Picker
 * prompt. Returns a `File` compatible with `loadPaperPhoto()`, `null` if cancelled,
 * or throws on unexpected failure.
 */
export async function pickPaperPhotoNative(): Promise<File | null> {
  if (!isNativeAndroid()) return null;
  try {
    const photo = await Camera.getPhoto({
      source: CameraSource.Prompt,
      resultType: CameraResultType.DataUrl,
      quality: 90,
      correctOrientation: true,
      allowEditing: false,
      saveToGallery: false,
      promptLabelHeader: 'Paper photo',
      promptLabelPhoto: 'Choose photo',
      promptLabelPicture: 'Take photo',
    });
    if (!photo.dataUrl) return null;
    const res = await fetch(photo.dataUrl);
    const blob = await res.blob();
    const ext = photo.format || 'jpeg';
    return new File([blob], `paper-photo.${ext}`, { type: blob.type || `image/${ext}` });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/cancel|dismiss|no image|user cancelled/i.test(msg)) return null;
    throw err;
  }
}
