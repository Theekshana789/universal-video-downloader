import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import SplashScreen from './components/SplashScreen.jsx';

function Root() {
  const [booted, setBooted] = useState(false);

  return (
    <>
      {!booted && <SplashScreen onComplete={() => setBooted(true)} />}
      {booted && <App />}
    </>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
