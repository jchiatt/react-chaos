import { fromStories } from 'react-chaos/gallery';
import { composeStories } from '@storybook/react';
import * as cardStories from './Card.stories';

export const cases = fromStories(composeStories(cardStories));
