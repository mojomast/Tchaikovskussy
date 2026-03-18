# Tchaikovskussy

Tchaikovskussy is a communication-first multilingual chat app. Each person chooses the language they want to write in and the language they want to read in, and the system acts like a BabelFish middle layer so people across languages can talk naturally.

This branch is now focused on multilingual communication. Tone modification is no longer part of the product experience. Admin controls remain for provider/model management, language access, user management, and context controls.

## Core Idea

```text
User types in their speaking language
        |
        v
Backend stores the sender's chosen language context
        |
        v
Each recipient gets the message translated into their preferred hearing language
        |
        v
People using different languages can converse in one room
```

## Product Direction

- communication-first multilingual chat
- separate user preferences for `speaking_language` and `perceiving_language`
- admin-managed allowed languages
- unilateral translation for each recipient
- admin-controlled model/provider selection remains available

Planned repo destination for the new product:
- `mojomast/Tchaikovskussy`

## Quick Start

### Prerequisites

- Python 3.10+
- Node.js 18+
- An API key for model-backed translation

### 1. Backend

```bash
cd backend
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
export LLM_API_KEY="your-key-here"
export ADMIN_PASSWORD="your-password"
python main.py
```

Backend runs at `http://localhost:8000`.

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend runs at `http://localhost:5173` and proxies API calls to the backend.

### 3. Use It

1. Open `http://localhost:5173`
2. Join with a username
3. Open **Settings**
4. Choose:
   - `I speak`
   - `I hear`
5. Enable BabelFish translation
6. Start chatting in your own language

## Help In The App

The UI includes a built-in `Help` panel that explains:
- how `I speak` and `I hear` work
- what `heard as` and `spoken in` mean on messages
- when to turn BabelFish translation on
- how to compare translated output with originals

### 4. Admin Setup

1. Open **Admin**
2. Enter the admin password
3. Configure:
   - model/provider
   - allowed languages

## BabelFish Preferences

Each user has these key settings:

- `speaking_language` — the language they intend to write in
- `perceiving_language` — the language they want to read in
- `translation_enabled` — whether incoming chat should be mediated into their hearing language

This creates a unilateral translation model:
- one sender writes once
- each recipient receives a version translated for them

## Admin Controls

The admin panel keeps the controls that matter for a communication tool:

- provider selection
- model selection
- API key management
- advanced model parameters
- allowed languages for users
- user management
- context/reset controls

## API Highlights

### Auth

```text
POST /auth/join
GET  /auth/session
POST /auth/admin
```

### User Preferences

```text
GET  /preferences
POST /preferences
```

Example update payload:

```json
{
  "translation_enabled": true,
  "speaking_language": "English",
  "perceiving_language": "Spanish"
}
```

### Admin Personalization

```text
GET  /admin/personalization
POST /admin/personalization
```

Example admin payload:

```json
{
  "available_languages": ["English", "Spanish", "German", "Japanese"]
}
```

## Development Status

Implemented on this branch:
- BabelFish-style speak/hear language settings
- admin-controlled language availability
- admin-controlled provider/model configuration
- personalized recipient-side translation flow
- updated UI copy toward communication-first chat
- built-in help panel for users

Still to do for the full fork:
- rename repo/package/service identifiers away from ToneChat
- continue trimming remaining backend compatibility fields tied to the old product history
