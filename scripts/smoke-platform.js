import 'dotenv/config';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { pool } from '../src/config/db.js';

const email = `platform-smoke-${Date.now()}@example.com`;
let userId;
let secondUserId;
let organizationId;
const server = app.listen(0);

try {
  const passwordHash = await bcrypt.hash('PlatformSmoke!123', 4);
  const user = await pool.query(
    `INSERT INTO users(email,password_hash,first_name,last_name,primary_role,status,email_verified_at)
     VALUES($1,$2,'Platform','Smoke','employer','active',NOW()) RETURNING id`,
    [email, passwordHash],
  );
  userId = user.rows[0].id;
  const token = jwt.sign({ sub: userId, role: 'employer' }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function request(path, options = {}, authToken = token) {
    const response = await fetch(`${base}${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json', ...options.headers },
    });
    const body = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(`${options.method || 'GET'} ${path}: ${response.status} ${body?.message || ''}`);
    return body;
  }

  async function expectStatus(path, status, options = {}, authToken = token) {
    const response = await fetch(`${base}${path}`, { ...options, headers: { Authorization:`Bearer ${authToken}`, 'Content-Type':'application/json', ...options.headers } });
    if (response.status !== status) throw new Error(`${options.method||'GET'} ${path}: expected ${status}, received ${response.status}`);
  }

  const checks = {};
  for (const endpoint of ['/dashboard', '/profile', '/work', '/posts', '/network', '/organizations', '/conversations', '/notifications', '/reviews']) {
    await request(endpoint);
    checks[endpoint] = 'ok';
  }
  await request('/profile', { method: 'PUT', body: JSON.stringify({ firstName: 'Platform', lastName: 'Smoke', headline: 'Integration tester', city: 'Toronto', province: 'Ontario' }) });
  await expectStatus('/jobs', 403);
  await expectStatus('/profile/certifications', 403, { method: 'POST', body: JSON.stringify({ name: 'Employer certificate' }) });
  for (const bytes of [[137,80,78,71,1],[137,80,78,71,2,3]]) {
    const avatarForm = new FormData(); avatarForm.append('image', new Blob([new Uint8Array(bytes)], { type:'image/png' }), 'avatar.png');
    const avatarUpload = await fetch(`${base}/profile/picture`, { method:'PUT', headers:{Authorization:`Bearer ${token}`}, body:avatarForm });
    if (!avatarUpload.ok) throw new Error(`Profile picture upload failed: ${avatarUpload.status}`);
  }
  const avatarProfile = await request('/profile');
  if (!avatarProfile.user.avatar_url) throw new Error('Profile picture URL was not returned');
  const avatarGet = await fetch(`http://127.0.0.1:${server.address().port}${avatarProfile.user.avatar_url}`);
  if (!avatarGet.ok || Number(avatarGet.headers.get('content-length')) !== 6) throw new Error('Replacement profile picture was not served');
  await request('/profile/picture', { method:'DELETE' });
  await expectStatus(`/users/${userId}/avatar`, 404, {}, token);
  const post = await request('/posts', { method: 'POST', body: JSON.stringify({ content: 'Temporary integration test post' }) });
  await request(`/posts/${post.post.id}`, { method: 'PATCH', body: JSON.stringify({ content: 'Edited temporary integration test post' }) });
  await request(`/posts/${post.post.id}/react`, { method: 'POST' });
  const comment = await request(`/posts/${post.post.id}/comments`, { method: 'POST', body: JSON.stringify({ content: 'Temporary comment' }) });
  await request(`/comments/${comment.comment.id}`, { method: 'PATCH', body: JSON.stringify({ content: 'Edited temporary comment' }) });
  const reply = await request(`/posts/${post.post.id}/comments`, { method: 'POST', body: JSON.stringify({ content: 'Temporary reply to comment', parentCommentId: comment.comment.id }) });
  const imageForm = new FormData();
  imageForm.append('content', 'Temporary image post');
  imageForm.append('images', new Blob([new Uint8Array([137,80,78,71,13,10,26,10])], { type: 'image/png' }), 'smoke-one.png');
  imageForm.append('images', new Blob([new Uint8Array([255,216,255,224,1,2,3,4])], { type: 'image/jpeg' }), 'smoke-two.jpg');
  const imageResponse = await fetch(`${base}/posts`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: imageForm });
  if (!imageResponse.ok) throw new Error(`Image upload failed: ${imageResponse.status}`);
  const imagePost = await imageResponse.json();
  if (imagePost.post.media.length !== 2) throw new Error('Multiple pictures were not saved');
  const dashboardImagePost = (await request('/dashboard')).posts.find((item) => item.id === imagePost.post.id);
  if (dashboardImagePost?.media.length !== 2) throw new Error('Dashboard community feed did not return attached pictures');
  const tooManyForm = new FormData();
  tooManyForm.append('content', 'This post must be rejected');
  for (let index=0;index<6;index+=1) tooManyForm.append('images', new Blob([new Uint8Array([137,80,78,71,index])], { type:'image/png' }), `too-many-${index}.png`);
  const tooManyResponse = await fetch(`${base}/posts`, { method:'POST', headers:{Authorization:`Bearer ${token}`}, body:tooManyForm });
  if (tooManyResponse.status !== 400) throw new Error(`Expected six-picture post to be rejected, received ${tooManyResponse.status}`);
  await expectStatus(`/posts/${imagePost.post.id}/comments`, 404, { method:'POST', body:JSON.stringify({ content:'Invalid cross-post reply', parentCommentId:comment.comment.id }) });
  const originalMediaUrls = imagePost.post.media.map((item) => item.url);
  for (const uploadedMediaUrl of originalMediaUrls) {
    const imageGet = await fetch(`http://127.0.0.1:${server.address().port}${uploadedMediaUrl}`);
    if (!imageGet.ok) throw new Error(`Uploaded image was not served: ${imageGet.status}`);
  }
  const editImageForm = new FormData();
  editImageForm.append('content', 'Edited temporary image post');
  editImageForm.append('removeMediaIds', JSON.stringify([imagePost.post.media[0].id]));
  editImageForm.append('images', new Blob([new Uint8Array([82,73,70,70,1,2,3,4])], { type: 'image/webp' }), 'smoke-three.webp');
  const editImageResponse = await fetch(`${base}/posts/${imagePost.post.id}`, { method:'PATCH', headers:{Authorization:`Bearer ${token}`}, body:editImageForm });
  if (!editImageResponse.ok) throw new Error(`Multiple image edit failed: ${editImageResponse.status}`);
  const editedImagePost = await editImageResponse.json();
  if (editedImagePost.post.media.length !== 2 || editedImagePost.post.media.some((item) => item.id === imagePost.post.media[0].id)) throw new Error('Selective media editing did not persist');
  await expectStatus(originalMediaUrls[0].replace('/api',''), 404);
  const visiblePost = (await request('/posts')).posts.find(item => item.id === post.post.id);
  const visibleReply = visiblePost.comments.find((item) => item.id === reply.comment.id);
  if (visiblePost.content !== 'Edited temporary integration test post' || visiblePost.comments[0]?.content !== 'Edited temporary comment' || visibleReply?.parent_comment_id !== comment.comment.id || visibleReply?.parent_first_name !== 'Platform') throw new Error('Edited post, visible comment, or reply relationship did not persist');
  const organization = await request('/organizations', { method: 'POST', body: JSON.stringify({ name: 'Temporary Care Test', type: 'home_care', city: 'Toronto', province: 'Ontario' }) });
  organizationId = organization.organization.id;
  await request(`/organizations/${organizationId}/follow`, { method: 'POST' });
  const second = await pool.query(`INSERT INTO users(email,password_hash,first_name,last_name,primary_role,status,email_verified_at) VALUES($1,$2,'Second','Tester','nurse','active',NOW()) RETURNING id`, [`second-${email}`, passwordHash]);
  secondUserId = second.rows[0].id;
  const secondToken = jwt.sign({ sub: secondUserId, role: 'nurse' }, process.env.JWT_SECRET, { expiresIn: '5m' });
  await request('/jobs', {}, secondToken);
  await request('/profile/certifications', { method: 'POST', body: JSON.stringify({ name: 'Test Certificate', issuer: 'Healthy Support' }) }, secondToken);
  await expectStatus(`/posts/${post.post.id}`, 404, { method:'DELETE' }, secondToken);
  await expectStatus(`/comments/${comment.comment.id}`, 404, { method:'DELETE' }, secondToken);
  await request(`/comments/${comment.comment.id}`, { method:'DELETE' });
  const afterCommentDelete = (await request('/posts')).posts.find(item=>item.id===post.post.id);
  if (afterCommentDelete.comments.some((item) => item.id === comment.comment.id) || !afterCommentDelete.comments.some((item) => item.id === reply.comment.id)) throw new Error('Deleted comment visibility or retained replies are incorrect');
  await request(`/posts/${post.post.id}`, { method:'DELETE' });
  await request(`/posts/${imagePost.post.id}`, { method:'DELETE' });
  for (const item of editedImagePost.post.media) await expectStatus(item.url.replace('/api',''), 404);
  const job = await request('/jobs', { method: 'POST', body: JSON.stringify({ organizationId, title: 'Temporary PSW Role', description: 'Integration test role', employmentType: 'full_time', city: 'Toronto', province: 'Ontario' }) });
  await request(`/jobs/${job.job.id}/save`, { method: 'POST' }, secondToken);
  const missingResumeResponse = await fetch(`${base}/jobs/${job.job.id}/apply`, { method:'POST', headers:{Authorization:`Bearer ${secondToken}`}, body:new FormData() });
  if (missingResumeResponse.status !== 400) throw new Error(`Expected missing resume to be rejected, received ${missingResumeResponse.status}`);
  const invalidDocumentForm = new FormData();
  invalidDocumentForm.append('resume', new Blob(['not a supported document'], { type:'text/plain' }), 'resume.txt');
  const invalidDocumentResponse = await fetch(`${base}/jobs/${job.job.id}/apply`, { method:'POST', headers:{Authorization:`Bearer ${secondToken}`}, body:invalidDocumentForm });
  if (invalidDocumentResponse.status !== 400) throw new Error(`Expected invalid resume type to be rejected, received ${invalidDocumentResponse.status}`);
  const applicationForm = new FormData();
  applicationForm.append('resume', new Blob([new Uint8Array([37,80,68,70,45,49,46,52])], { type:'application/pdf' }), 'smoke-resume.pdf');
  applicationForm.append('coverLetter', new Blob([new Uint8Array([37,80,68,70,45,49,46,52,10])], { type:'application/pdf' }), 'smoke-cover-letter.pdf');
  applicationForm.append('coverLetterText', 'Temporary application');
  applicationForm.append('firstName', 'Second');
  applicationForm.append('lastName', 'Tester');
  applicationForm.append('email', `second-${email}`);
  applicationForm.append('phone', '416-555-0100');
  applicationForm.append('summary', 'Experienced care professional.');
  applicationForm.append('skills', 'Personal care, documentation');
  applicationForm.append('experience', 'Community care experience');
  const applicationResponse = await fetch(`${base}/jobs/${job.job.id}/apply`, { method:'POST', headers:{Authorization:`Bearer ${secondToken}`}, body:applicationForm });
  if (!applicationResponse.ok) throw new Error(`Job application failed: ${applicationResponse.status}`);
  const application = (await applicationResponse.json()).application;
  const applicants = await request(`/jobs/${job.job.id}/applications`);
  if (applicants.applications.length !== 1 || !applicants.applications[0].has_resume || !applicants.applications[0].has_cover_letter || applicants.applications[0].applicant_phone !== '416-555-0100') throw new Error('Employer application view did not return uploaded documents and form fields');
  const persistedApplication = await pool.query(`SELECT OCTET_LENGTH(resume_data) resume_bytes,OCTET_LENGTH(cover_letter_data) cover_bytes,resume_size_bytes,cover_letter_size_bytes,applicant_email,professional_summary,skills,recent_experience FROM job_applications WHERE id=$1`, [application.id]);
  if (persistedApplication.rows[0]?.resume_bytes !== 8 || persistedApplication.rows[0]?.cover_bytes !== 9 || persistedApplication.rows[0]?.resume_size_bytes !== 8 || persistedApplication.rows[0]?.applicant_email !== `second-${email}` || !persistedApplication.rows[0]?.skills) throw new Error('Application form or document data was not persisted completely');
  const resumeDownload = await fetch(`${base}/applications/${application.id}/documents/resume`, { headers:{Authorization:`Bearer ${token}`} });
  if (!resumeDownload.ok || (await resumeDownload.arrayBuffer()).byteLength !== 8) throw new Error('Employer resume download failed');
  await expectStatus(`/applications/${application.id}/documents/resume`, 404, {}, jwt.sign({ sub: crypto.randomUUID(), role:'employer' }, process.env.JWT_SECRET, { expiresIn:'5m' }));
  await request(`/network/${secondUserId}/connect`, { method: 'POST' });
  await request(`/connections/${secondUserId}`, { method:'DELETE' });
  await request(`/network/${secondUserId}/connect`, { method: 'POST' });
  await request(`/connections/${userId}`, { method: 'PATCH', body: JSON.stringify({ status: 'accepted' }) }, secondToken);
  const reviewRequest = await request('/review-requests', { method:'POST', body:JSON.stringify({ addresseeId:secondUserId, message:'Please review our work together.' }) });
  const persistedReviewRequest = await pool.query(`SELECT rr.id,n.id notification_id FROM review_requests rr LEFT JOIN notifications n ON n.entity_type='review_request' AND n.entity_id=rr.id WHERE rr.id=$1`, [reviewRequest.request.id]);
  if (!persistedReviewRequest.rows[0]?.notification_id) throw new Error('Review request and notification were not persisted together');
  await expectStatus('/review-requests', 409, { method:'POST', body:JSON.stringify({ addresseeId:secondUserId }) });
  await expectStatus(`/review-requests/${reviewRequest.request.id}`, 404, { method:'PATCH', body:JSON.stringify({ status:'completed', rating:5, content:'A requester cannot answer their own request.' }) });
  await request(`/review-requests/${reviewRequest.request.id}`, { method:'PATCH', body:JSON.stringify({ status:'completed', rating:5, title:'Strong collaborator', content:'A dependable and professional connection.' }) }, secondToken);
  const conversation = await request('/conversations', { method: 'POST', body: JSON.stringify({ userId: secondUserId, message: 'Temporary hello' }) });
  await request(`/conversations/${conversation.conversation.id}/messages`, {}, secondToken);
  await request(`/conversations/${conversation.conversation.id}/messages`, { method: 'POST', body: JSON.stringify({ body: 'Temporary reply' }) }, secondToken);
  const notification = await pool.query(`INSERT INTO notifications(user_id,type,title,body) VALUES($1,'system','Temporary notification','Integration test') RETURNING id`, [userId]);
  await request(`/notifications/${notification.rows[0].id}/read`, { method: 'PATCH' });
  const relationship = await pool.query(`INSERT INTO work_relationships(psw_user_id,organization_id,verified_by_psw,verified_by_employer) VALUES($1,$2,true,true) RETURNING id`, [secondUserId, organizationId]);
  await request('/reviews', { method: 'POST', body: JSON.stringify({ relationshipId: relationship.rows[0].id, revieweeOrganizationId: organizationId, rating: 5, title: 'Temporary review', content: 'Integration test review' }) }, secondToken);
  console.log(JSON.stringify({ authenticatedReads: checks, profileWrite:'ok', profilePictureReplaceAndRemove:'ok', communityWrites:'ok', dashboardPostPictures:'ok', postAndCommentEditing:'ok', commentRepliesAndParentDeletion:'ok', authorOnlyDeletion:'ok', multipleImageUploadEditingServingAndCleanup:'ok', organizationWrites:'ok', jobApplicationDocumentsAndAuthorization:'ok', connectionCancelAndReconnect:'ok', connectionReviewRequestsAndAuthorization:'ok', messagingFlow:'ok', notificationFlow:'ok', verifiedReviewFlow:'ok' }, null, 2));
} finally {
  if (organizationId) await pool.query('DELETE FROM organizations WHERE id=$1', [organizationId]);
  if (secondUserId) await pool.query('DELETE FROM users WHERE id=$1', [secondUserId]);
  if (userId) await pool.query('DELETE FROM users WHERE id=$1', [userId]);
  await pool.end();
  await new Promise((resolve) => server.close(resolve));
}
