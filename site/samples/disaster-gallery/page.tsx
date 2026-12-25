// #region page
import axe from 'axe-core';
import { Gallery } from 'react-chaos/gallery';
import { cases } from './gallery.cases';

export function GalleryPage() {
  return <Gallery cases={cases} axe={axe} />;
}
// #endregion page
