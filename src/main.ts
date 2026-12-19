import { mount } from 'svelte';
import '@fontsource/metamorphous';
import '@fontsource/medievalsharp';
import '@fontsource/geist-mono/400.css';
import '@fontsource/geist-mono/700.css';
import '@fontsource-variable/roboto-mono';
import './styles/global.css';
import App from './App.svelte';

const app = mount(App, { target: document.getElementById('app')! });

export default app;
