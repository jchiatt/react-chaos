import { useState, type ReactNode } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { Chaos, SteadyState } from 'react-chaos';
import { Friends, Lyrics, Play, Queue, Track } from './Parts';
import {
  friends,
  lyrics,
  queue,
  REQUIRES,
  type Boundaries,
  type Region as RegionId,
} from './parts';

/**
 * A small music player. Four of its parts are chaos sites, five are regions,
 * and `boundaries` moves its error boundaries around.
 */
export function Gibbon({
  boundaries,
  attempt,
}: {
  boundaries: Boundaries;
  /** A boundary that caught an error tries again when this changes. */
  attempt?: unknown;
}) {
  const [playing, setPlaying] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [beat, setBeat] = useState(0);

  const track = (
    <Region id="track">
      <Chaos id="track">
        <Track
          title="Everything Is Fine"
          artist="The Fallbacks"
          beat={beat}
          onLoad={setLoaded}
        />
      </Chaos>
    </Region>
  );
  const play = (
    <Region id="play">
      <Play
        playing={playing}
        loaded={loaded}
        beat={beat}
        onBeat={setBeat}
        onToggle={() => setPlaying(!playing)}
      />
    </Region>
  );
  const others = {
    lyrics: (
      <Region id="lyrics">
        <Chaos id="lyrics">
          <Lyrics
            lines={lyrics}
            line={playing ? Math.floor(beat / 16) : undefined}
          />
        </Chaos>
      </Region>
    ),
    queue: (
      <Region id="queue">
        <Chaos id="queue">
          <Queue tracks={queue} />
        </Chaos>
      </Region>
    ),
    friends: (
      <Region id="friends">
        <Chaos id="friends">
          <Friends people={friends} />
        </Chaos>
      </Region>
    ),
  };

  if (boundaries === 'app') {
    return (
      <Boundary area="app" says="Something went wrong." attempt={attempt}>
        <div className="g-player">
          {track}
          {play}
        </div>
        {others.lyrics}
        {others.queue}
        {others.friends}
      </Boundary>
    );
  }
  return (
    <div className="g-app">
      {boundaries === 'feature' ? (
        <Boundary
          area="player"
          says="The player has stopped."
          attempt={attempt}
        >
          {track}
          {play}
        </Boundary>
      ) : (
        <div className="g-player">
          <Boundary area="track" says="No track to show." attempt={attempt}>
            {track}
          </Boundary>
          <Boundary area="play" says="No controls." attempt={attempt}>
            {play}
          </Boundary>
        </div>
      )}
      <Boundary area="lyrics" says="No lyrics right now." attempt={attempt}>
        {others.lyrics}
      </Boundary>
      <Boundary area="queue" says="The queue is unavailable." attempt={attempt}>
        {others.queue}
      </Boundary>
      <Boundary area="friends" says="Friends are offline." attempt={attempt}>
        {others.friends}
      </Boundary>
    </div>
  );
}

/** A part whose survival counts. It is up for as long as it is on the page. */
function Region({ id, children }: { id: RegionId; children: ReactNode }) {
  const requires = REQUIRES[id];
  return (
    <SteadyState id={id} requires={requires && [requires]}>
      <div className={`g-region g-${id}-region`} data-region={id}>
        {children}
      </div>
    </SteadyState>
  );
}

function Boundary({
  area,
  says,
  attempt,
  children,
}: {
  area: string;
  says: string;
  attempt: unknown;
  children: ReactNode;
}) {
  return (
    <div className={`g-boundary g-${area}`}>
      <ErrorBoundary
        resetKeys={[attempt]}
        fallbackRender={({ error }) => <Fallback says={says} error={error} />}
      >
        {children}
      </ErrorBoundary>
    </div>
  );
}

export function Fallback({ says, error }: { says: string; error: unknown }) {
  return (
    <div className="g-fallback">
      <p>{says}</p>
      <p className="g-caught">
        {error instanceof Error ? error.name : 'Error'} caught here
      </p>
    </div>
  );
}
