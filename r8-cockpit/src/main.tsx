import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import { Experience } from './experience/Experience.tsx';
import './ui/styles.css';

// The sound bench stays available at #bench.
createRoot(document.getElementById('root')!).render(location.hash.startsWith('#bench') ? <App /> : <Experience />);
