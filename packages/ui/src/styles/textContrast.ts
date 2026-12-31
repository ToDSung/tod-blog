const canvas = document.createElement('canvas');
canvas.width = 1;
canvas.height = 1;
const context = canvas.getContext('2d', { willReadFrequently: true })!;

const luminanceOfLayers = (...colors: string[]) => {
  colors.forEach(color => {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  });
  const [red, green, blue] = Array.from(
    context.getImageData(0, 0, 1, 1).data,
    channel => {
      const value = channel / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    }
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

export const textContrast = (element: Element, ...surfaces: Element[]) => {
  const layers = [...surfaces, element].map(
    layer => getComputedStyle(layer).backgroundColor
  );
  const background = luminanceOfLayers(...layers);
  const text = luminanceOfLayers(...layers, getComputedStyle(element).color);
  return (
    (Math.max(background, text) + 0.05) / (Math.min(background, text) + 0.05)
  );
};
