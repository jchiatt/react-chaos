// Enough of Storybook to check the sample without installing it.
declare module '@storybook/react' {
  export function composeStories<Module extends object>(
    stories: Module,
  ): Module;
}
