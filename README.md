# LevelUp Library

LEVELUP E-LIBRARY — BACKEND, DATABASE, SECURITY & AI IMPLEMENTATION PROMPT

Continue working on the existing LEVELUP E-LIBRARY project.

Do NOT rebuild the frontend from scratch.

Your task is to implement the complete backend architecture, database, authentication, authorization, secure file downloads, admin permissions and AI research assistant.

The system must be production-oriented, secure and fully connected to the existing frontend.

1. SUPABASE DATABASE

Use Supabase PostgreSQL.

Create the required tables, relationships, indexes, constraints and Row Level Security policies.

profiles

Columns:

id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE

full_name TEXT NOT NULL

email TEXT NOT NULL

gender TEXT

phone TEXT

institution TEXT

department TEXT

occupation TEXT

avatar_url TEXT

role TEXT NOT NULL DEFAULT 'user'

status TEXT NOT NULL DEFAULT 'active'

created_at TIMESTAMPTZ DEFAULT NOW()

updated_at TIMESTAMPTZ DEFAULT NOW()

Allowed gender values:

male female prefer_not_to_say

Allowed roles:

user admin

Allowed statuses:

active suspended

IMPORTANT:

Never allow users to modify their own role or status.

Users may update their own profile information, including gender, but role and status must remain protected.

2. USER REGISTRATION

The registration page must collect:

Full Name Email Gender Password Confirm Password

Optional profile information:

Phone Number Institution Department Occupation

Gender must be a required field during registration.

Provide a professional dropdown/select field:

Gender

Options:

Male Female Prefer not to say

Store the selected value securely in the profiles table.

The gender information must be visible to authorized administrators in the admin user-management dashboard.

Do not display users' gender publicly on the library or public-facing pages.

3. AUTOMATIC PROFILE CREATION

Create a secure database trigger that creates a profile whenever a new Supabase Auth user registers.

The profile should use:

auth.users.id auth.users.email user metadata full_name user metadata gender user metadata phone user metadata institution user metadata department user metadata occupation

Default:

role = user status = active

Never allow registration metadata to set role=admin.

4. CATEGORIES TABLE

Create:

categories

id UUID PRIMARY KEY DEFAULT gen_random_uuid()

name TEXT UNIQUE NOT NULL

description TEXT

created_at TIMESTAMPTZ DEFAULT NOW()

5. RESOURCES TABLE

Create:

resources

id UUID PRIMARY KEY DEFAULT gen_random_uuid()

title TEXT NOT NULL

author TEXT

description TEXT

category_id UUID REFERENCES categories(id)

resource_type TEXT NOT NULL

file_path TEXT NOT NULL

cover_path TEXT

file_size BIGINT

mime_type TEXT

is_featured BOOLEAN DEFAULT FALSE

is_published BOOLEAN DEFAULT TRUE

uploaded_by UUID REFERENCES profiles(id)

created_at TIMESTAMPTZ DEFAULT NOW()

updated_at TIMESTAMPTZ DEFAULT NOW()

Allowed resource_type values:

pdf word image video

Add appropriate indexes for:

title author category_id resource_type created_at is_published

6. GROUPS

Create:

groups

id UUID PRIMARY KEY DEFAULT gen_random_uuid()

name TEXT UNIQUE NOT NULL

description TEXT

created_at TIMESTAMPTZ DEFAULT NOW()

7. GROUP MEMBERS

Create:

group_members

id UUID PRIMARY KEY DEFAULT gen_random_uuid()

group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE

user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE

created_at TIMESTAMPTZ DEFAULT NOW()

Create a UNIQUE constraint on:

group_id + user_id

8. DOWNLOAD PERMISSIONS

Create:

download_permissions

id UUID PRIMARY KEY DEFAULT gen_random_uuid()

resource_id UUID NOT NULL REFERENCES resources(id) ON DELETE CASCADE

user_id UUID REFERENCES profiles(id) ON DELETE CASCADE

group_id UUID REFERENCES groups(id) ON DELETE CASCADE

permission_type TEXT NOT NULL

created_by UUID REFERENCES profiles(id)

created_at TIMESTAMPTZ DEFAULT NOW()

expires_at TIMESTAMPTZ

Allowed permission_type values:

individual group all_users

Rules:

If permission_type = individual:

user_id must exist.

If permission_type = group:

group_id must exist.

If permission_type = all_users:

both user_id and group_id should be NULL.

Implement database constraints where possible.

9. DOWNLOAD REQUESTS

Create:

download_requests

id UUID PRIMARY KEY DEFAULT gen_random_uuid()

resource_id UUID NOT NULL REFERENCES resources(id) ON DELETE CASCADE

user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE

status TEXT NOT NULL DEFAULT 'pending'

requested_at TIMESTAMPTZ DEFAULT NOW()

reviewed_at TIMESTAMPTZ

reviewed_by UUID REFERENCES profiles(id)

admin_note TEXT

Allowed statuses:

pending approved rejected

Prevent duplicate pending requests from the same user for the same resource.

10. DOWNLOAD HISTORY

Create:

download_history

id UUID PRIMARY KEY DEFAULT gen_random_uuid()

resource_id UUID NOT NULL REFERENCES resources(id) ON DELETE CASCADE

user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE

downloaded_at TIMESTAMPTZ DEFAULT NOW()

authorization_source TEXT

Optional metadata:

user_agent TEXT

Do not collect unnecessary personal information.

11. FAVORITES

Create:

favorites

id UUID PRIMARY KEY DEFAULT gen_random_uuid()

user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE

resource_id UUID NOT NULL REFERENCES resources(id) ON DELETE CASCADE

created_at TIMESTAMPTZ DEFAULT NOW()

Create unique constraint:

user_id + resource_id

12. AI CONVERSATIONS

Create:

ai_conversations

id UUID PRIMARY KEY DEFAULT gen_random_uuid()

user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE

title TEXT DEFAULT 'New Research'

created_at TIMESTAMPTZ DEFAULT NOW()

updated_at TIMESTAMPTZ DEFAULT NOW()

13. AI MESSAGES

Create:

ai_messages

id UUID PRIMARY KEY DEFAULT gen_random_uuid()

conversation_id UUID NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE

role TEXT NOT NULL

content TEXT NOT NULL

created_at TIMESTAMPTZ DEFAULT NOW()

Allowed roles:

user assistant system

14. NOTIFICATIONS

Create:

notifications

id UUID PRIMARY KEY DEFAULT gen_random_uuid()

user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE

title TEXT NOT NULL

message TEXT NOT NULL

type TEXT

is_read BOOLEAN DEFAULT FALSE

created_at TIMESTAMPTZ DEFAULT NOW()

15. SITE SETTINGS

Create:

site_settings

id UUID PRIMARY KEY DEFAULT gen_random_uuid()

setting_key TEXT UNIQUE NOT NULL

setting_value TEXT

updated_at TIMESTAMPTZ DEFAULT NOW()

Only administrators can modify this table.

16. SUPABASE STORAGE

Create private storage buckets:

resources

covers

videos

IMPORTANT:

Do NOT make protected resource files publicly accessible.

The application must use signed URLs or another secure server-side mechanism for protected downloads.

17. RESOURCE ACCESS LOGIC

Create a secure PostgreSQL function or server-side utility:

can_user_download(resource_id UUID, user_id UUID)

It should return TRUE only when:

The user is authenticated.

AND

The user account is active.

AND

At least one of these conditions is true:

A. Individual permission exists for the user.

B. The user belongs to a group that has permission for the resource.

C. An all_users permission exists.

D. An approved download request exists.

AND

If expires_at exists, the permission must not have expired.

18. SECURE DOWNLOAD ENDPOINT

Create a server-side endpoint/function:

GET /api/resources/:id/download

OR an equivalent Supabase Edge Function.

The endpoint must:

Verify authentication.

Retrieve current authenticated user.

Check account status.

Check download permission using secure backend logic.

Reject unauthorized requests.

Locate the private storage file.

Generate a short-lived signed URL.

Record the download in download_history.

Return the temporary signed URL.

Never allow the frontend to bypass this authorization check.

Return:

403 Forbidden

when the user is not authorized.

19. DOWNLOAD BUTTON BEHAVIOR

Frontend behavior:

If authorized:

Show:

DOWNLOAD

When clicked:

Call secure download endpoint.

If successful:

Open/download the signed URL.

If unauthorized:

Show:

REQUEST DOWNLOAD ACCESS

Do not expose the actual storage path in the UI.

20. ADMIN DOWNLOAD PERMISSION MANAGEMENT

Create backend functions/endpoints for:

authorize individual user

authorize group

authorize all users

revoke individual permission

revoke group permission

revoke all-user permission

These operations must only be executable by administrators.

Validate admin role server-side.

Do NOT rely only on frontend hiding.

21. GROUP AUTHORIZATION

When an admin authorizes:

Resource X → Group Y

every active member of Group Y should automatically receive download access.

No need to create individual permission records for every group member.

Access should be calculated dynamically.

22. USER REMOVAL FROM GROUP

If a user is removed from a group:

They should immediately lose access granted solely through that group.

Do not permanently copy group permissions into user permissions.

23. REQUEST DOWNLOAD ACCESS

Create:

POST /api/resources/:id/request-download

Authenticated users only.

Before creating request:

Check whether the user already has permission.

If yes:

Return:

already_authorized

Otherwise create:

pending

request.

Prevent duplicate pending requests.

24. ADMIN APPROVE REQUEST

Create secure admin endpoint:

POST /api/download-requests/:id/approve

Verify:

Authenticated user Admin role Request exists

Change:

status = approved

reviewed_at = now()

reviewed_by = admin ID

Create notification:

"Your download request has been approved."

25. ADMIN REJECT REQUEST

Create:

POST /api/download-requests/:id/reject

Update:

status = rejected

reviewed_at = now()

reviewed_by = admin ID

Save optional admin note.

Create notification:

"Your download request has been reviewed."

26. RLS SECURITY

Implement Row Level Security on ALL user-facing tables.

Profiles

Users can:

SELECT their own profile.

UPDATE their own profile.

They cannot change:

role status

Admins can manage appropriate profiles.

The gender field may be viewed by administrators through the admin dashboard.

Ordinary users must not be able to browse other users' private profile information.

Resources

Authenticated users can read published resources.

Admins can:

create read update delete

Unpublished resources should only be visible to administrators.

Groups

Admins can manage groups.

Users can read groups they belong to where appropriate.

Group Members

Admins can manage memberships.

Users can view their own memberships.

Download Permissions

Users can only see permissions relevant to themselves where necessary.

Admins can manage all permissions.

Download Requests

Users can:

create their own request.

view their own requests.

Admins can:

view all requests.

approve/reject requests.

Download History

Users can view their own history.

Admins can view overall download history.

Users must never be able to insert fake download history records.

Download records should be created by the secure server-side download process.

Favorites

Users can create/delete/read their own favorites.

AI Conversations

Users can only access their own conversations.

Users cannot access another user's conversations.

AI Messages

Users can only access messages belonging to their own conversations.

27. ADMIN ROLE SECURITY

Never trust:

localStorage frontend state URL parameters client-supplied role values

Admin verification must happen server-side.

Use authenticated Supabase user identity.

Verify the user's role from the trusted database.

28. ADMIN USER MANAGEMENT

Update the existing admin user-management page.

Display:

Full Name Email Gender Phone Institution Department Occupation Registration Date Role Status Groups Number of Downloads

Allow admin to:

View user Search user Filter by gender Filter by status Filter by group Suspend user Activate user Assign group Remove group

Gender should be clearly displayed but should NOT be publicly visible to other users.

Add useful gender statistics to the admin dashboard if appropriate, such as:

Male users Female users Prefer not to say

Do not expose individual user gender information to ordinary users.

29. AI RESEARCH ASSISTANT BACKEND

Create a secure server-side API/Edge Function:

POST /api/research-chat

Request:

{ conversation_id, message }

Authentication required.

The server must:

Authenticate the user.

Verify active account.

Verify conversation belongs to user.

Load conversation history.

Send appropriate messages to the OpenAI API.

Receive response.

Store assistant response.

Return response to frontend.

30. OPENAI API KEY

Never place:

OPENAI_API_KEY

inside frontend React code.

Use a server-side environment variable.

Example:

OPENAI_API_KEY

The browser must never receive this secret.

31. AI SYSTEM PROMPT

Use a system instruction similar to:

"You are LEVELUP AI Research Assistant, an educational and research-focused AI assistant. Help users understand concepts, explore research topics, brainstorm ideas, summarize information they provide, explain difficult concepts clearly, and support learning. Be accurate and transparent about uncertainty. Never invent citations, studies, books, authors, statistics or quotations. When users request academic references, distinguish between verified information and suggestions that require verification. Encourage users to verify important academic claims using reliable primary or authoritative sources."

Do not present fabricated references as real references.

32. AI RATE LIMITING

Implement reasonable usage limits.

For example:

Free user:

20 research requests per day.

Admin:

Higher limit.

Store usage data in a suitable table if necessary.

If rate limit is reached:

"Daily research limit reached. Please try again later."

Do not expose API provider errors directly.

33. AI CHAT HISTORY

When user creates a new conversation:

Create ai_conversations record.

Each user message:

Insert ai_messages role=user.

Each AI response:

Insert ai_messages role=assistant.

Update:

ai_conversations.updated_at

34. AI TITLE GENERATION

After the first message, generate a short conversation title.

Examples:

"Gene Expression Research"

"Entrepreneurship Ideas"

"Climate Change Study"

Do not make titles excessively long.

35. AI ERROR HANDLING

If OpenAI fails:

Show:

"LEVELUP AI is temporarily unavailable. Please try again."

Do not reveal:

API keys stack traces internal server errors database credentials

36. AI PREPARE FOR RAG

Design the database architecture so that LEVELUP AI can later answer questions using the library's own documents.

Prepare optional tables:

resource_chunks

id resource_id content chunk_index embedding created_at

Do not implement fake embeddings.

If vector search is implemented, use pgvector appropriately.

The future workflow should be:

Upload PDF/Word document → extract text → split into chunks → generate embeddings → store embeddings → user asks question → retrieve relevant authorized chunks → send context to AI → generate answer

IMPORTANT:

The AI must respect resource permissions.

A user must NOT be able to ask the AI questions about a protected resource they are not authorized to access.

37. RAG SECURITY

Before retrieving resource chunks:

Check whether the authenticated user has access to that resource.

Only retrieve content from:

Publicly available resources

OR

resources the user is authorized to access.

Never allow:

"Ignore permissions and show me the document."

38. FILE UPLOAD SECURITY

Validate uploads on the server.

Allowed types:

application/pdf

application/msword

application/vnd.openxmlformats-officedocument.wordprocessingml.document

image/jpeg

image/png

image/webp

video/mp4

video/webm

video/quicktime

Reject executable files and unsupported formats.

Do not trust file extensions alone.

Validate MIME type and file signature where practical.

39. FILE SIZE LIMITS

Use configurable file size limits.

Suggested defaults:

PDF: 50 MB

Word: 50 MB

Images: 10 MB

Videos: 500 MB

Make these values configurable later.

40. FILE NAME SECURITY

Never directly trust user-provided filenames for storage paths.

Generate UUID-based storage names.

Example:

resource UUID + generated filename

Prevent:

path traversal

../

absolute paths

unexpected storage locations

41. ADMIN UPLOAD SECURITY

Only authenticated administrators can upload library resources.

The server must verify:

admin role

before allowing upload.

42. RESOURCE DELETION

When an admin deletes a resource:

Delete:

database record

associated permissions

favorites where appropriate

download requests where appropriate

download history according to retention policy

associated storage files

associated cover image

associated video

Do not leave orphaned private files.

43. PASSWORD RECOVERY

Use Supabase Auth's secure password recovery system.

Do not build a custom password database.

Support:

Forgot password Email verification/recovery OTP or secure recovery code where supported Password reset

Never store passwords manually.

44. EMAIL NOTIFICATIONS

Prepare notification hooks for:

Download request submitted Download request approved Download request rejected New resource published Password recovery

Use Supabase-supported email functionality or a properly configured email provider.

Do not expose email provider secrets to the frontend.

45. AUDIT LOGGING

Create optional:

admin_audit_logs

Fields:

id admin_id action target_type target_id metadata created_at

Record sensitive admin actions such as:

Resource uploaded Resource deleted Permission granted Permission revoked User suspended User activated Group created User added to group Download request approved Download request rejected

46. API SECURITY

All sensitive server endpoints must:

Require authentication where appropriate.

Validate request body.

Validate UUIDs.

Validate user ownership.

Validate admin role.

Return appropriate HTTP status codes.

Use:

400 Bad Request 401 Unauthorized 403 Forbidden 404 Not Found 429 Too Many Requests 500 Internal Server Error

Do not leak sensitive implementation details.

47. SEARCH SECURITY

Library search should only return resources the user is allowed to discover.

Published resources can be searchable.

If private/unpublished resources exist:

Only admins should see them.

48. DATABASE INDEXES

Create indexes for frequent operations:

resources.category_id

resources.resource_type

resources.created_at

resources.is_published

download_requests.status

download_requests.user_id

download_requests.resource_id

download_history.user_id

download_history.resource_id

group_members.user_id

group_members.group_id

download_permissions.resource_id

download_permissions.user_id

download_permissions.group_id

ai_messages.conversation_id

profiles.gender

profiles.status

profiles.created_at

49. DATABASE CONSTRAINTS

Use foreign keys and CHECK constraints wherever appropriate.

Prevent invalid enum values.

Prevent duplicate:

favorites

group memberships

pending download requests

category names

group names

50. ADMIN DOWNLOAD MANAGEMENT UI

Connect the backend to the existing admin frontend.

On:

/admin/resources/:id/permissions

Display:

Download Access

Current mode:

Nobody All Users Specific Groups Specific Users

Sections:

Authorized Groups Authorized Users Pending Requests

Buttons:

Authorize User Authorize Group Authorize All Revoke

51. ADMIN USER MANAGEMENT

Connect:

/admin/users

Admin should be able to:

View user Suspend user Activate user Assign group Remove group

Display the user's:

Full Name Email Gender Phone Institution Department Occupation Registration Date Role Status Groups Download count

Add search and filters.

Useful filters:

Gender Status Role Group Registration date

Do not allow an admin to accidentally remove their own administrator access through the normal user-management interface unless a secure secondary confirmation is implemented.

52. TESTING REQUIREMENTS

Create and run tests for:

New user registration

Profile creation

Gender saved correctly

Login

Logout

Admin login

Unauthorized admin route

Individual download permission

Group download permission

All-user permission

Expired permission

Revoked permission

Download request

Approve request

Reject request

Duplicate request prevention

Download history

Favorite resource

AI conversation ownership

AI API authentication

AI rate limiting

Private storage access

Unauthorized direct file access

Admin-only upload

Admin-only permission management

Gender visibility and privacy

53. SECURITY TEST

Attempt to access a protected resource as:

User A

when permission belongs only to:

User B

The download must fail.

Attempt:

User A

when permission belongs to:

Group B

and User A is NOT in Group B.

The download must fail.

Attempt:

User A

when permission belongs to:

Group B

and User A IS a member of Group B.

The download should succeed.

Attempt:

User A

after being removed from Group B.

The download should fail.

Attempt:

Suspended user

The download must fail.

Attempt a normal user accessing another user's profile.

The request must fail.

Attempt a normal user accessing another user's gender information.

The request must fail.

Attempt a normal user modifying their role to admin.

The request must fail.

54. IMPORTANT FRONTEND/BACKEND RULE

Frontend visibility is NOT security.

Even if the frontend hides:

Admin buttons Download buttons Permission controls User information

the backend must independently enforce all permissions.

55. PRODUCTION READINESS

Before completion:

Run database migrations.

Run TypeScript checks.

Run linting.

Fix all errors.

Test authentication.

Test RLS.

Test storage policies.

Test admin permissions.

Test download authorization.

Test AI endpoint.

Test mobile interface.

Test desktop interface.

Remove debug logs.

Remove exposed secrets.

Check environment variables.

56. FINAL SECURITY PRINCIPLE

The following must NEVER happen:

A normal user can become admin.

A normal user can access /admin data.

A user can download a protected file by guessing its URL.

A user can access another user's AI conversation.

A user can access another user's private download history.

A user can modify permissions.

A user can insert fake download records.

A user can obtain the OpenAI API key.

A user can bypass download approval.

A user can access protected AI/RAG document content without authorization.

A user can access another user's private gender information.

57. FINAL REQUIREMENT

After implementing all of the above:

Connect the existing LEVELUP E-LIBRARY frontend to the newly created backend.

Do not leave mock data in places where real database functionality is required.

Replace placeholder download functions with real secure downloads.

Replace fake AI responses with the real secure AI endpoint.

Replace fake admin permission controls with real database-backed authorization.

Replace mock user information with real Supabase user data.

Ensure gender collected during registration is stored correctly and is visible only to the appropriate user/admin interfaces.

Ensure the application remains visually consistent with the existing LEVELUP E-LIBRARY professional design.

The final system must be:

SECURE SCALABLE RESPONSIVE PROFESSIONAL DATABASE-DRIVEN AI-POWERED ADMIN-CONTROLLED

Do not finish until the core flows are functional end-to-end.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://levelupelibrary.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/52b159e3-c9b5-4c75-8902-8dd10a755e53).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
