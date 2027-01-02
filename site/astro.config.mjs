import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import { reactChaos } from './react-chaos.mjs';

export default defineConfig({
  site: 'https://reactchaos.dev',
  trailingSlash: 'never',
  // Styles that every page needs should not wait for a request of their own.
  build: { inlineStylesheets: 'auto' },
  devToolbar: { enabled: false },
  integrations: [
    react(),
    sitemap({
      customPages: ['storefront', 'design-system', 'signup'].map(
        (name) => `https://reactchaos.dev/examples/${name}`,
      ),
    }),
    starlight({
      title: 'React Chaos',
      description:
        'Guides for React Chaos: find out what one crash takes down, what a bad response leaves blank, which layouts break on real content, where a form disagrees with its schema, and what a deploy does to a tab that is open.',
      disable404Route: true,
      credits: false,
      customCss: ['./src/styles/tokens.css', './src/styles/docs.css'],
      components: {
        Header: './src/components/DocsHeader.astro',
        Footer: './src/components/DocsFooter.astro',
        Head: './src/components/DocsHead.astro',
        MobileMenuFooter: './src/components/DocsMenuFooter.astro',
        ThemeProvider: './src/components/ThemeProvider.astro',
        ThemeSelect: './src/components/ThemeToggle.astro',
      },
      expressiveCode: {
        defaultProps: {
          overridesByLang: { sh: { frame: 'none', wrap: true } },
        },
        themes: ['github-dark-default', 'github-light-default'],
        styleOverrides: {
          borderRadius: '0.5rem',
          borderColor: 'var(--line)',
          codeFontFamily: 'var(--mono)',
          uiFontFamily: 'var(--sans)',
          codeBackground: 'var(--band)',
          frames: {
            shadowColor: 'transparent',
            editorTabBarBackground: 'var(--band)',
            editorActiveTabBackground: 'var(--band)',
            editorTabBarBorderBottomColor: 'var(--line)',
            editorActiveTabIndicatorTopColor: 'transparent',
            terminalBackground: 'var(--band)',
            terminalTitlebarBackground: 'var(--band)',
            terminalTitlebarBorderBottomColor: 'var(--line)',
          },
        },
      },
      sidebar: [
        {
          label: 'Start',
          items: [
            { label: 'Getting started', slug: 'docs' },
            'docs/turning-chaos-on',
          ],
        },
        {
          label: 'Find what breaks',
          items: [
            'docs/error-boundaries',
            'docs/blast-radius',
            'docs/bad-responses',
            'docs/disaster-gallery',
            'docs/form-fuzz',
            'docs/old-tab',
          ],
        },
        {
          label: 'Look up',
          items: [
            'docs/api',
            'docs/migrating',
            { label: 'Releases', link: '/releases' },
          ],
        },
      ],
      editLink: {
        baseUrl: 'https://github.com/jchiatt/react-chaos/edit/master/site/',
      },
    }),
  ],
  vite: {
    resolve: { alias: reactChaos, dedupe: ['react', 'react-dom'] },
    server: { fs: { allow: ['..'] } },
    // The security policy takes fonts from the site alone, so none is written into the CSS.
    build: {
      assetsInlineLimit: (file) =>
        file.endsWith('.woff2') ? false : undefined,
    },
  },
});
