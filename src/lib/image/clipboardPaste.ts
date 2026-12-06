async function normalizeImageBlobToSupportedFile(
  blob: Blob,
  suggestedName?: string
): Promise<File> {
  const type = blob.type.toLowerCase();
  if (type === 'image/png' || type === 'image/jpeg' || type === 'image/webp') {
    const ext = type === 'image/jpeg' ? 'jpg' : type.split('/')[1];
    const name =
      suggestedName && suggestedName.trim()
        ? suggestedName
        : `pasted_image.${ext}`;
    return new File([blob], name, { type });
  }

  // Convert other clipboard raster formats (e.g., image/bmp, image/gif) to PNG
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Clipboard data is not a readable image.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to initialize canvas for pasted image.');
    ctx.drawImage(img, 0, 0);
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to decode pasted image.'))),
        'image/png'
      );
    });
    return new File([pngBlob], 'pasted_image.png', { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function extractImageFileFromDataTransfer(
  clipboardData: DataTransfer | null
): Promise<File | null> {
  if (!clipboardData) return null;

  // 1. Check clipboard items (screenshots, copied browser images, files)
  if (clipboardData.items) {
    for (let i = 0; i < clipboardData.items.length; i++) {
      const item = clipboardData.items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          return normalizeImageBlobToSupportedFile(file, file.name);
        }
      }
    }
  }

  // 2. Fallback to clipboardData.files
  if (clipboardData.files && clipboardData.files.length > 0) {
    for (let i = 0; i < clipboardData.files.length; i++) {
      const file = clipboardData.files[i];
      if (
        file.type.startsWith('image/') ||
        /\.(png|jpe?g|webp)$/i.test(file.name)
      ) {
        return normalizeImageBlobToSupportedFile(file, file.name);
      }
    }
  }

  return null;
}

export async function readImageFileFromNavigatorClipboard(): Promise<File> {
  if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
    throw new Error(
      'Direct clipboard button access is unavailable in this browser context. Press Ctrl+V (or Cmd+V) or right-click inside the paste box.'
    );
  }

  let items: ClipboardItems;
  try {
    items = await navigator.clipboard.read();
  } catch (err) {
    throw new Error(
      err instanceof DOMException && err.name === 'NotAllowedError'
        ? 'Clipboard permission was denied. Allow clipboard access or press Ctrl+V (Cmd+V) to paste.'
        : 'Unable to read clipboard. Press Ctrl+V (Cmd+V) or right-click inside the paste box.'
    );
  }

  const preferredOrder = ['image/png', 'image/jpeg', 'image/webp'];

  for (const item of items) {
    for (const mime of preferredOrder) {
      if (item.types.includes(mime)) {
        const blob = await item.getType(mime);
        return normalizeImageBlobToSupportedFile(blob);
      }
    }
    const anyImageMime = item.types.find((t) => t.startsWith('image/'));
    if (anyImageMime) {
      const blob = await item.getType(anyImageMime);
      return normalizeImageBlobToSupportedFile(blob);
    }
  }

  throw new Error('No image found in clipboard. Copy an image or take a screenshot first.');
}
