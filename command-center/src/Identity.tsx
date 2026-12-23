import emblem from './brand/thala-emblem.svg?raw';
import wordmark from './brand/thala-wordmark.svg?raw';
const image = (svg: string) => 'data:image/svg+xml,' + encodeURIComponent(svg);
export function Identity() { return <><img className="emblem" src={image(emblem)} alt=""/><img className="wordmark" src={image(wordmark)} alt="THALA"/></>; }
const paths: Record<string,string> = {workflows:'M3 5h5v5H3zM16 14h5v5h-5zM8 7h9v7M5 10v9h11',agents:'M7 4h10v10H7zM4 21v-4h16v4M10 8h4M12 1v3', 'agent-room':'M3 4h18v12H9l-6 5zM7 8h10M7 12h7',workspace:'M3 5h7l2 3h9v12H3z',settings:'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l3 3M15 15l3 3M6 18l3-3M15 9l3-3M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0'};
export function NavIcon({name}:{name:string}) {return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="square" strokeLinejoin="miter"><path d={paths[name]}/></svg>;}
