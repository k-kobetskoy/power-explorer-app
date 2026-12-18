import { APP_PROTOCOL } from './app-protocol';

// Custom protocol for deep linking
const DEEP_LINK_URL = `${APP_PROTOCOL}://auth`;

// Pages the browser shows after sign-in; both send the user back to the app through the deep link
export const AUTH_SUCCESS_PAGE = `
<!DOCTYPE html>
<html>
<head>
  <title>Authentication Complete</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100vh;
      margin: 0;
      background-color: #f0f0f0;
    }
    .container {
      text-align: center;
      padding: 2rem;
      max-width: 450px;
    }
    h2 {
      color: #414141;
      margin-bottom: 1rem;
    }            
  </style>
</head>
<body>
  <div class="container">
    <h2>Authentication Complete</h2>
  </div>
  
  <script>
    // Automatically redirect to the app after a short delay
    setTimeout(() => {
      window.location.href = "${DEEP_LINK_URL}";
    }, 500); 
  </script>
</body>
</html>

`;

export const AUTH_ERROR_PAGE = `
<!DOCTYPE html>
<html>
<head>
  <title>Authentication Failed</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100vh;
      margin: 0;
      background-color: #f0f0f0;
    }
    .container {
      text-align: center;
      padding: 2rem;
      max-width: 450px;
    }
    h2 {
      color: #d83b01;
      margin-bottom: 1rem;
    }
    p {
      margin-bottom: 1.5rem;
      color: #333;
      line-height: 1.5;
    }
    .error-details {
      font-size: 0.9rem;
      color: #666;
      margin-bottom: 1.5rem;
      padding: 10px;
      background-color: #f8f8f8;
      border-radius: 4px;
      border-left: 3px solid #d83b01;
      text-align: left;
      word-break: break-word;
    }
  </style>
</head>
<body>
  <div class="container">
    <h2>Authentication Failed</h2>
    <p>There was a problem with the authentication process.</p>
    <div class="error-details" id="errorDetails"></div>
  </div>
  
  <script>
    // Get error from URL if available
    const urlParams = new URLSearchParams(window.location.search);
    const error = urlParams.get('error');
    const errorDesc = urlParams.get('error_description');
    if (error || errorDesc) {
      document.getElementById('errorDetails').textContent = errorDesc || error;
    } else {
      document.getElementById('errorDetails').style.display = 'none';
    }
    
    // Automatically redirect to the app after a short delay
    setTimeout(() => {
      window.location.href = "${DEEP_LINK_URL}";
    }, 500);
  </script>
</body>
</html>

`;
