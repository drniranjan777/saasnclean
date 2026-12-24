import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/rubik/wght.css';
import './styles.css';
import App from './App.jsx';

const data = JSON.parse(document.getElementById('page-data').textContent);
hydrateRoot(document.getElementById('root'), <BrowserRouter><App data={data} /></BrowserRouter>);
