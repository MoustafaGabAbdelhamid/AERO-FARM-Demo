// A photo from the camera is made smaller before it is sent: a phone's 12 million dots are far more than a
// person needs to see which crop it is, and a weak signal would need minutes for them.
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

const LONGEST_SIDE = 1600;
const QUALITY = 0.7; // about 300 to 500 KB

export async function smallPhoto(photo: { uri: string; width: number; height: number }): Promise<{ uri: string; base64: string }> {
  const work = ImageManipulator.manipulate(photo.uri);
  if (Math.max(photo.width, photo.height) > LONGEST_SIDE) work.resize(photo.width >= photo.height ? { width: LONGEST_SIDE } : { height: LONGEST_SIDE });
  const made = await (await work.renderAsync()).saveAsync({ compress: QUALITY, format: SaveFormat.JPEG, base64: true });
  return { uri: made.uri, base64: made.base64! };
}
