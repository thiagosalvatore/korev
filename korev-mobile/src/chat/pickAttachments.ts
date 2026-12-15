import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { fileName } from '../../../korev-desktop/src/shared/format';
import { attempt } from '../attempt';
import { chooseOption } from '../chooseOption';
import { useConnection } from '../korev';

export interface PickedFile {
  name: string;
  uri: string;
}

type Source = 'photos' | 'files';

const SOURCES: Source[] = ['photos', 'files'];
const SOURCE_LABELS: Record<Source, string> = {
  photos: 'Photo library',
  files: 'Files',
};
const PHOTO_QUALITY = 0.7;

async function pickPhotos(): Promise<PickedFile[]> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    quality: PHOTO_QUALITY,
    preferredAssetRepresentationMode:
      ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  if (result.canceled) return [];
  return result.assets.map((asset) => ({
    name: fileName(asset.uri),
    uri: asset.uri,
  }));
}

async function pickFiles(): Promise<PickedFile[]> {
  const result = await DocumentPicker.getDocumentAsync({ multiple: true });
  if (result.canceled) return [];
  return result.assets.map((asset) => ({ name: asset.name, uri: asset.uri }));
}

export async function pickAttachments(): Promise<PickedFile[]> {
  const source = await chooseOption('Attach', SOURCES, SOURCE_LABELS);
  if (source === 'photos') return pickPhotos();
  if (source === 'files') return pickFiles();
  return [];
}

export type Attachments = ReturnType<typeof useAttachments>;

export function useAttachments(workspaceId: string | null) {
  const { api } = useConnection();
  const [attachments, setAttachments] = useState<string[]>([]);
  const [uploading, setUploading] = useState(0);

  async function upload(file: PickedFile) {
    await attempt(`Korev could not attach ${file.name}`, async () => {
      const saved = await api.saveAttachment(
        workspaceId,
        file.name,
        await new File(file.uri).base64(),
      );
      if (saved.ok) setAttachments((current) => [...current, saved.value]);
      return saved;
    });
    setUploading((count) => count - 1);
  }

  async function attach() {
    const picked = await pickAttachments();
    setUploading((count) => count + picked.length);
    for (const file of picked) await upload(file);
  }

  function remove(file: string) {
    setAttachments((current) => current.filter((entry) => entry !== file));
  }

  return { attachments, uploading, attach, remove, setAttachments };
}
