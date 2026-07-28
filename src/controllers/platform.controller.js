import { pool } from '../config/db.js';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';

const text = (value, max = 5000) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const mediaUrl = (postId, mediaId) => `/api/posts/${postId}/images/${mediaId}`;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validDocumentSignature(file) {
  if (!file?.buffer?.length) return false;
  if (file.mimetype === 'application/pdf') return file.buffer.subarray(0, 5).toString() === '%PDF-';
  if (file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    return file.buffer[0] === 0x50 && file.buffer[1] === 0x4b;
  }
  if (file.mimetype === 'application/msword') {
    return file.buffer.subarray(0, 8).equals(Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]));
  }
  return false;
}

function removedMediaIds(value) {
  if (!value) return [];
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(parsed) ? [...new Set(parsed.filter((id) => typeof id === 'string' && uuidPattern.test(id)))] : [];
  } catch {
    return [];
  }
}

export async function dashboard(req, res, next) {
  try {
    const id = req.user.sub;
    const employer = req.user.role === 'employer';
    const roleStats = employer
      ? await Promise.all([
        pool.query(`SELECT COUNT(*)::int count FROM organization_members WHERE user_id=$1`, [id]),
        pool.query(`SELECT COUNT(*)::int count FROM jobs WHERE posted_by=$1 AND status='published'`, [id]),
        pool.query(`SELECT COUNT(*)::int count FROM job_applications a JOIN jobs j ON j.id=a.job_id WHERE j.posted_by=$1`, [id]),
      ])
      : await Promise.all([
        pool.query(`SELECT COUNT(*)::int count FROM jobs WHERE status='published'`),
        pool.query(`SELECT COUNT(*)::int count FROM job_applications WHERE applicant_id=$1`, [id]),
      ]);
    const [user, connections, notifications, posts] = await Promise.all([
      pool.query(`SELECT u.first_name,u.headline,u.bio,u.city,u.province,CASE WHEN upm.user_id IS NOT NULL THEN '/api/users/'||u.id||'/avatar' END avatar_url FROM users u LEFT JOIN user_profile_media upm ON upm.user_id=u.id WHERE u.id=$1`, [id]),
      pool.query(`SELECT COUNT(*)::int count FROM connections WHERE status='accepted' AND (requester_id=$1 OR addressee_id=$1)`, [id]),
      pool.query(`SELECT COUNT(*)::int count FROM notifications WHERE user_id=$1 AND read_at IS NULL`, [id]),
      pool.query(`SELECT p.id,p.content,p.created_at,p.updated_at,u.first_name,u.last_name,COALESCE((SELECT json_agg(json_build_object('id',pm.id,'url','/api/posts/'||p.id||'/images/'||pm.id,'sort_order',pm.sort_order) ORDER BY pm.sort_order) FROM post_media pm WHERE pm.post_id=p.id),'[]'::json) media FROM posts p JOIN users u ON u.id=p.author_id WHERE p.deleted_at IS NULL AND p.visibility='public' ORDER BY p.created_at DESC LIMIT 5`),
    ]);
    const profile = user.rows[0] || {};
    const completion = Math.round(([profile.headline, profile.bio, profile.city, profile.province, profile.avatar_url].filter(Boolean).length / 5) * 100);
    const stats = employer
      ? { organizations: roleStats[0].rows[0].count, postedJobs: roleStats[1].rows[0].count, candidates: roleStats[2].rows[0].count }
      : { profileCompletion: completion, jobs: roleStats[0].rows[0].count, applications: roleStats[1].rows[0].count };
    res.json({ stats: { ...stats, connections: connections.rows[0].count, unreadNotifications: notifications.rows[0].count }, posts: posts.rows });
  } catch (error) { next(error); }
}

export async function getProfile(req, res, next) {
  try {
    const id = req.user.sub;
    const queries = await Promise.all([
      pool.query(`SELECT u.id,u.email,u.first_name,u.last_name,u.phone,CASE WHEN upm.user_id IS NOT NULL THEN '/api/users/'||u.id||'/avatar' END avatar_url,u.headline,u.bio,u.city,u.province,u.country,u.postal_code,u.primary_role FROM users u LEFT JOIN user_profile_media upm ON upm.user_id=u.id WHERE u.id=$1`, [id]),
      pool.query(`SELECT * FROM psw_profiles WHERE user_id=$1`, [id]),
      pool.query(`SELECT c.* FROM certifications c WHERE user_id=$1 ORDER BY issue_date DESC NULLS LAST`, [id]),
      pool.query(`SELECT * FROM work_experiences WHERE user_id=$1 ORDER BY start_date DESC`, [id]),
      pool.query(`SELECT * FROM education WHERE user_id=$1 ORDER BY end_date DESC NULLS LAST`, [id]),
      pool.query(`SELECT s.id,s.name,s.category,us.years_experience FROM user_skills us JOIN skills s ON s.id=us.skill_id WHERE us.user_id=$1 ORDER BY s.name`, [id]),
      pool.query(`SELECT l.id,l.name,ul.proficiency FROM user_languages ul JOIN languages l ON l.id=ul.language_id WHERE ul.user_id=$1 ORDER BY l.name`, [id]),
      pool.query(`SELECT * FROM availability WHERE user_id=$1 ORDER BY day_of_week,start_time`, [id]),
      pool.query(`SELECT id,name,category FROM skills WHERE active=true ORDER BY category,name`),
      pool.query(`SELECT id,name FROM languages ORDER BY name`),
    ]);
    res.json({ user: queries[0].rows[0], pswProfile: queries[1].rows[0], certifications: queries[2].rows, experience: queries[3].rows, education: queries[4].rows, skills: queries[5].rows, languages: queries[6].rows, availability: queries[7].rows, reference: { skills: queries[8].rows, languages: queries[9].rows } });
  } catch (error) { next(error); }
}

export async function updateProfile(req, res, next) {
  try {
    const b = req.body;
    const firstName=text(b.firstName,80),lastName=text(b.lastName,80);
    if(!firstName||!lastName)return res.status(400).json({message:'First and last name are required'});
    const result = await pool.query(`UPDATE users SET first_name=$2,last_name=$3,phone=$4,headline=$5,bio=$6,city=$7,province=$8,postal_code=$9,updated_at=NOW() WHERE id=$1 RETURNING id,email,first_name,last_name,phone,headline,bio,city,province,postal_code,primary_role`, [req.user.sub,firstName,lastName,text(b.phone,30)||null,text(b.headline,180)||null,text(b.bio)||null,text(b.city,100)||null,text(b.province,100)||null,text(b.postalCode,20)||null]);
    res.json({ user: result.rows[0] });
  } catch (error) { next(error); }
}

export async function getUserAvatar(req,res,next){try{const r=await pool.query(`SELECT upm.data,upm.mime_type FROM user_profile_media upm JOIN users u ON u.id=upm.user_id WHERE upm.user_id=$1 AND u.deleted_at IS NULL`,[req.params.id]);if(!r.rowCount)return res.status(404).json({message:'Profile picture not found'});res.set({'Content-Type':r.rows[0].mime_type,'Content-Length':r.rows[0].data.length,'Cache-Control':'no-cache','Cross-Origin-Resource-Policy':'cross-origin','X-Content-Type-Options':'nosniff'});res.send(r.rows[0].data);}catch(e){next(e)}}
export async function updateProfilePicture(req,res,next){try{if(!req.file)return res.status(400).json({message:'Choose a profile picture'});await pool.query(`INSERT INTO user_profile_media(user_id,data,mime_type,original_name,size_bytes) VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id) DO UPDATE SET data=EXCLUDED.data,mime_type=EXCLUDED.mime_type,original_name=EXCLUDED.original_name,size_bytes=EXCLUDED.size_bytes,updated_at=NOW()`,[req.user.sub,req.file.buffer,req.file.mimetype,req.file.originalname,req.file.size]);res.json({avatarUrl:`/api/users/${req.user.sub}/avatar`});}catch(e){next(e)}}
export async function deleteProfilePicture(req,res,next){try{await pool.query(`DELETE FROM user_profile_media WHERE user_id=$1`,[req.user.sub]);res.status(204).end();}catch(e){next(e)}}

export async function addProfileItem(req, res, next) {
  try {
    const id=req.user.sub,b=req.body; let result;
    if(req.params.section==='certifications') result=await pool.query(`INSERT INTO certifications(user_id,name,issuing_organization,credential_id,issue_date,expiry_date) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[id,text(b.name,180),text(b.issuer,180)||null,text(b.credentialId,120)||null,b.issueDate||null,b.expiryDate||null]);
    else if(req.params.section==='experience') result=await pool.query(`INSERT INTO work_experiences(user_id,organization_name,job_title,start_date,end_date,is_current,description) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,[id,text(b.organization,180),text(b.jobTitle,160),b.startDate,b.endDate||null,Boolean(b.isCurrent),text(b.description)||null]);
    else if(req.params.section==='education') result=await pool.query(`INSERT INTO education(user_id,institution,program,credential,start_date,end_date) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[id,text(b.institution,180),text(b.program,180),text(b.credential,120)||null,b.startDate||null,b.endDate||null]);
    else if(req.params.section==='skills') result=await pool.query(`INSERT INTO user_skills(user_id,skill_id,years_experience) VALUES($1,$2,$3) ON CONFLICT(user_id,skill_id) DO UPDATE SET years_experience=EXCLUDED.years_experience RETURNING *`,[id,Number(b.skillId),Number(b.yearsExperience)||0]);
    else if(req.params.section==='languages') result=await pool.query(`INSERT INTO user_languages(user_id,language_id,proficiency) VALUES($1,$2,$3) ON CONFLICT(user_id,language_id) DO UPDATE SET proficiency=EXCLUDED.proficiency RETURNING *`,[id,Number(b.languageId),text(b.proficiency,30)]);
    else if(req.params.section==='availability') result=await pool.query(`INSERT INTO availability(user_id,day_of_week,start_time,end_time,available_overnight) VALUES($1,$2,$3,$4,$5) RETURNING *`,[id,Number(b.dayOfWeek),b.startTime,b.endTime,Boolean(b.overnight)]);
    else return res.status(404).json({message:'Profile section not found'});
    res.status(201).json({item:result.rows[0]});
  } catch(error){ next(error); }
}

export async function listOrganizations(req,res,next){try{const r=await pool.query(`SELECT o.*,COUNT(om.user_id)::int member_count,EXISTS(SELECT 1 FROM organization_follows f WHERE f.organization_id=o.id AND f.user_id=$1) following FROM organizations o LEFT JOIN organization_members om ON om.organization_id=o.id WHERE o.deleted_at IS NULL GROUP BY o.id ORDER BY o.name`,[req.user.sub]);res.json({organizations:r.rows});}catch(e){next(e)}}
export async function createOrganization(req,res,next){const c=await pool.connect();try{const b=req.body;await c.query('BEGIN');const slug=`${text(b.name,180).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}-${Date.now().toString(36)}`;const r=await c.query(`INSERT INTO organizations(name,slug,organization_type,description,website_url,email,phone,city,province,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,[text(b.name,180),slug,b.type||'other',text(b.description)||null,text(b.website)||null,text(b.email,255)||null,text(b.phone,30)||null,text(b.city,100)||null,text(b.province,100)||null,req.user.sub]);await c.query(`INSERT INTO organization_members(organization_id,user_id,role,is_owner) VALUES($1,$2,'employer',true)`,[r.rows[0].id,req.user.sub]);await c.query('COMMIT');res.status(201).json({organization:r.rows[0]});}catch(e){await c.query('ROLLBACK');next(e)}finally{c.release()}}
export async function toggleOrganizationFollow(req,res,next){try{const found=await pool.query(`DELETE FROM organization_follows WHERE user_id=$1 AND organization_id=$2 RETURNING organization_id`,[req.user.sub,req.params.id]);if(!found.rowCount)await pool.query(`INSERT INTO organization_follows(user_id,organization_id) VALUES($1,$2)`,[req.user.sub,req.params.id]);res.json({following:!found.rowCount});}catch(e){next(e)}}

export async function createJob(req,res,next){try{const b=req.body;const member=await pool.query(`SELECT 1 FROM organization_members WHERE organization_id=$1 AND user_id=$2`,[b.organizationId,req.user.sub]);if(!member.rowCount)return res.status(403).json({message:'Organization membership required'});const r=await pool.query(`INSERT INTO jobs(organization_id,posted_by,title,description,requirements,employment_type,workplace_type,city,province,hourly_rate_min,hourly_rate_max,status,published_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'published',NOW()) RETURNING *`,[b.organizationId,req.user.sub,text(b.title,180),text(b.description),text(b.requirements)||null,b.employmentType||'full_time',b.workplaceType||'on_site',text(b.city,100)||null,text(b.province,100)||null,Number(b.rateMin)||null,Number(b.rateMax)||null]);res.status(201).json({job:r.rows[0]});}catch(e){next(e)}}
export async function myWork(req,res,next){try{const id=req.user.sub;if(req.user.role==='employer'){const [posted,organizations]=await Promise.all([pool.query(`SELECT j.id,j.title,j.status,j.created_at,COUNT(a.id)::int application_count FROM jobs j LEFT JOIN job_applications a ON a.job_id=j.id WHERE j.posted_by=$1 GROUP BY j.id ORDER BY j.created_at DESC`,[id]),pool.query(`SELECT o.id,o.name FROM organization_members m JOIN organizations o ON o.id=m.organization_id WHERE m.user_id=$1 ORDER BY o.name`,[id])]);return res.json({applications:[],savedJobs:[],postedJobs:posted.rows,organizations:organizations.rows});}const [applications,saved]=await Promise.all([pool.query(`SELECT a.id,a.status,a.applied_at,j.title,o.name organization_name FROM job_applications a JOIN jobs j ON j.id=a.job_id JOIN organizations o ON o.id=j.organization_id WHERE a.applicant_id=$1 ORDER BY a.applied_at DESC`,[id]),pool.query(`SELECT j.id,j.title,j.city,j.province,o.name organization_name,s.saved_at FROM saved_jobs s JOIN jobs j ON j.id=s.job_id JOIN organizations o ON o.id=j.organization_id WHERE s.user_id=$1 ORDER BY s.saved_at DESC`,[id])]);res.json({applications:applications.rows,savedJobs:saved.rows,postedJobs:[],organizations:[]});}catch(e){next(e)}}
export async function saveJob(req,res,next){try{const d=await pool.query(`DELETE FROM saved_jobs WHERE user_id=$1 AND job_id=$2 RETURNING job_id`,[req.user.sub,req.params.id]);if(!d.rowCount)await pool.query(`INSERT INTO saved_jobs(user_id,job_id) VALUES($1,$2)`,[req.user.sub,req.params.id]);res.json({saved:!d.rowCount});}catch(e){next(e)}}
export async function applyJob(req,res,next){try{
  const resume=req.files?.resume?.[0],cover=req.files?.coverLetter?.[0];
  if(!resume)return res.status(400).json({message:'Please attach your resume'});
  if(!validDocumentSignature(resume)||cover&&!validDocumentSignature(cover))return res.status(400).json({message:'One of the documents does not match its reported file type'});
  if(!uuidPattern.test(req.params.id))return res.status(400).json({message:'Invalid job'});
  const job=await pool.query(`SELECT 1 FROM jobs WHERE id=$1 AND status='published'`,[req.params.id]);
  if(!job.rowCount)return res.status(404).json({message:'This job is no longer accepting applications'});
  const firstName=text(req.body.firstName,80),lastName=text(req.body.lastName,80),email=text(req.body.email,255);
  if(!firstName||!lastName||!emailPattern.test(email))return res.status(400).json({message:'A valid name and email are required'});
  const r=await pool.query(`INSERT INTO job_applications(job_id,applicant_id,cover_letter,resume_data,resume_name,resume_mime_type,resume_size_bytes,cover_letter_data,cover_letter_name,cover_letter_mime_type,cover_letter_size_bytes,applicant_first_name,applicant_last_name,applicant_email,applicant_phone,professional_summary,skills,recent_experience) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) ON CONFLICT(job_id,applicant_id) DO NOTHING RETURNING id,status,applied_at`,[req.params.id,req.user.sub,text(req.body.coverLetterText)||null,resume.buffer,resume.originalname,resume.mimetype,resume.size,cover?.buffer||null,cover?.originalname||null,cover?.mimetype||null,cover?.size||null,firstName,lastName,email,text(req.body.phone,30)||null,text(req.body.summary,1000)||null,text(req.body.skills,2000)||null,text(req.body.experience,3000)||null]);
  if(!r.rowCount)return res.status(409).json({message:'You already applied to this job'});
  res.status(201).json({application:r.rows[0]});
}catch(e){next(e)}}

export async function listJobApplications(req,res,next){try{
  if(!uuidPattern.test(req.params.id))return res.status(400).json({message:'Invalid job'});
  const r=await pool.query(`SELECT a.id,a.status,a.applied_at,a.cover_letter,a.applicant_phone,a.professional_summary,a.skills,a.recent_experience,COALESCE(a.applicant_first_name,u.first_name) first_name,COALESCE(a.applicant_last_name,u.last_name) last_name,COALESCE(a.applicant_email,u.email) email,u.headline,
    (a.resume_data IS NOT NULL) has_resume,a.resume_name,
    (a.cover_letter_data IS NOT NULL) has_cover_letter,a.cover_letter_name
    FROM job_applications a JOIN jobs j ON j.id=a.job_id JOIN users u ON u.id=a.applicant_id
    WHERE a.job_id=$1 AND j.posted_by=$2 ORDER BY a.applied_at DESC`,[req.params.id,req.user.sub]);
  res.json({applications:r.rows});
}catch(e){next(e)}}

export async function parseResume(req,res,next){let parser;try{
  if(!req.file)return res.status(400).json({message:'Please attach a resume'});
  if(!validDocumentSignature(req.file))return res.status(400).json({message:'The resume does not match its reported file type'});
  let resumeText='';
  if(req.file.mimetype==='application/pdf'){
    parser=new PDFParse({data:req.file.buffer});
    const result=await parser.getText();
    resumeText=result.text;
  }else if(req.file.mimetype==='application/vnd.openxmlformats-officedocument.wordprocessingml.document'){
    resumeText=(await mammoth.extractRawText({buffer:req.file.buffer})).value;
  }else{
    return res.status(422).json({message:'Automatic form filling supports PDF and DOCX resumes. You can still complete the form manually.'});
  }
  const normalized=resumeText.replace(/\r/g,'').replace(/[ \t]+/g,' ').trim();
  if(!normalized)return res.status(422).json({message:'No readable text was found. Please complete the form manually.'});
  const lines=normalized.split('\n').map(line=>line.trim()).filter(Boolean);
  const email=normalized.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i)?.[0]||'';
  const phone=normalized.match(/(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}/)?.[0]||'';
  const section=(names,nextNames)=>{const start=lines.findIndex(line=>names.some(name=>line.toLowerCase().replace(/[:\s]/g,'')===name));if(start<0)return'';const rest=lines.slice(start+1);const end=rest.findIndex(line=>nextNames.some(name=>line.toLowerCase().replace(/[:\s]/g,'')===name));return rest.slice(0,end<0?Math.min(rest.length,8):end).join('\n').slice(0,3000)};
  const headings=['experience','workexperience','employment','skills','technicalskills','education','certifications','summary','professionalprofile','profile'];
  const skills=section(['skills','technicalskills'],headings.filter(x=>!['skills','technicalskills'].includes(x)));
  const experience=section(['experience','workexperience','employment'],headings.filter(x=>!['experience','workexperience','employment'].includes(x)));
  const summary=section(['summary','professionalprofile','profile'],headings.filter(x=>!['summary','professionalprofile','profile'].includes(x)))||lines.slice(1,4).join(' ').slice(0,1000);
  const possibleName=lines.find(line=>!line.includes('@')&&!/\d{3}/.test(line)&&line.length>=3&&line.length<=80)||'';
  const nameParts=possibleName.split(/\s+/);
  res.json({fields:{firstName:nameParts[0]||'',lastName:nameParts.slice(1).join(' '),email,phone,summary,skills,experience}});
}catch(e){next(e)}finally{if(parser)await parser.destroy().catch(()=>{})}}

export async function downloadApplicationDocument(req,res,next){try{
  const type=req.params.type;
  if(!['resume','cover-letter'].includes(type))return res.status(404).json({message:'Document not found'});
  if(!uuidPattern.test(req.params.id))return res.status(400).json({message:'Invalid application'});
  const prefix=type==='resume'?'resume':'cover_letter';
  const r=await pool.query(`SELECT a.${prefix}_data data,a.${prefix}_name name,a.${prefix}_mime_type mime_type
    FROM job_applications a JOIN jobs j ON j.id=a.job_id
    WHERE a.id=$1 AND (a.applicant_id=$2 OR j.posted_by=$2)`,[req.params.id,req.user.sub]);
  if(!r.rowCount||!r.rows[0].data)return res.status(404).json({message:'Document not found'});
  const file=r.rows[0]; res.set({'Content-Type':file.mime_type,'Content-Disposition':`attachment; filename="${file.name.replace(/["\r\n]/g,'_')}"`,'X-Content-Type-Options':'nosniff'}); res.send(file.data);
}catch(e){next(e)}}

export async function listPosts(req,res,next){try{const r=await pool.query(`SELECT p.id,p.content,p.created_at,p.updated_at,p.author_id,u.first_name,u.last_name,(SELECT COUNT(*)::int FROM post_comments c WHERE c.post_id=p.id AND c.deleted_at IS NULL) comment_count,(SELECT COUNT(*)::int FROM post_reactions pr WHERE pr.post_id=p.id) reaction_count,EXISTS(SELECT 1 FROM post_reactions mine WHERE mine.post_id=p.id AND mine.user_id=$1) reacted,COALESCE((SELECT json_agg(json_build_object('id',pm.id,'url','/api/posts/'||p.id||'/images/'||pm.id,'sort_order',pm.sort_order) ORDER BY pm.sort_order) FROM post_media pm WHERE pm.post_id=p.id),'[]'::json) media,COALESCE((SELECT json_agg(row_to_json(comment_row) ORDER BY comment_row.created_at) FROM (SELECT c.id,c.content,c.created_at,c.updated_at,c.author_id,c.parent_comment_id,cu.first_name,cu.last_name,pu.first_name parent_first_name,pu.last_name parent_last_name FROM post_comments c JOIN users cu ON cu.id=c.author_id LEFT JOIN post_comments pc ON pc.id=c.parent_comment_id LEFT JOIN users pu ON pu.id=pc.author_id WHERE c.post_id=p.id AND c.deleted_at IS NULL) comment_row),'[]'::json) comments FROM posts p JOIN users u ON u.id=p.author_id WHERE p.deleted_at IS NULL AND p.visibility='public' ORDER BY p.created_at DESC LIMIT 50`,[req.user.sub]);res.json({posts:r.rows});}catch(e){next(e)}}
export async function getPostImage(req,res,next){try{const r=await pool.query(`SELECT pm.data,pm.mime_type FROM post_media pm JOIN posts p ON p.id=pm.post_id WHERE pm.post_id=$1 AND pm.id=$2 AND p.deleted_at IS NULL AND p.visibility='public'`,[req.params.postId,req.params.mediaId]);if(!r.rowCount)return res.status(404).json({message:'Image not found'});res.set({'Content-Type':r.rows[0].mime_type,'Content-Length':r.rows[0].data.length,'Cache-Control':'public, max-age=31536000, immutable','Cross-Origin-Resource-Policy':'cross-origin','X-Content-Type-Options':'nosniff'});res.send(r.rows[0].data);}catch(e){next(e)}}
export async function createPost(req,res,next){const c=await pool.connect();try{const content=text(req.body.content);if(!content)return res.status(400).json({message:'Post content is required'});const files=req.files||[];await c.query('BEGIN');const r=await c.query(`INSERT INTO posts(author_id,content,visibility) VALUES($1,$2,$3) RETURNING *`,[req.user.sub,content,req.body.visibility||'public']);const media=[];for(const [sortOrder,file] of files.entries()){const inserted=await c.query(`INSERT INTO post_media(post_id,data,mime_type,original_name,size_bytes,sort_order) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,sort_order`,[r.rows[0].id,file.buffer,file.mimetype,file.originalname,file.size,sortOrder]);media.push({id:inserted.rows[0].id,url:mediaUrl(r.rows[0].id,inserted.rows[0].id),sort_order:inserted.rows[0].sort_order});}await c.query('COMMIT');res.status(201).json({post:{...r.rows[0],media}});}catch(e){await c.query('ROLLBACK');next(e)}finally{c.release()}}
export async function updatePost(req,res,next){const c=await pool.connect();try{const content=text(req.body.content);if(!content)return res.status(400).json({message:'Post content is required'});const files=req.files||[],removeIds=removedMediaIds(req.body.removeMediaIds);await c.query('BEGIN');const r=await c.query(`UPDATE posts SET content=$3,media_url=NULL,updated_at=NOW() WHERE id=$1 AND author_id=$2 AND deleted_at IS NULL RETURNING *`,[req.params.id,req.user.sub,content]);if(!r.rowCount){await c.query('ROLLBACK');return res.status(404).json({message:'Post not found or you cannot edit it'});}if(removeIds.length)await c.query(`DELETE FROM post_media WHERE post_id=$1 AND id=ANY($2::uuid[])`,[req.params.id,removeIds]);const count=await c.query(`SELECT COUNT(*)::int count FROM post_media WHERE post_id=$1`,[req.params.id]);if(count.rows[0].count+files.length>5){await c.query('ROLLBACK');return res.status(400).json({message:'A post can contain up to 5 pictures'});}const nextOrder=await c.query(`SELECT COALESCE(MAX(sort_order),-1)::int+1 next FROM post_media WHERE post_id=$1`,[req.params.id]);for(const [offset,file] of files.entries())await c.query(`INSERT INTO post_media(post_id,data,mime_type,original_name,size_bytes,sort_order) VALUES($1,$2,$3,$4,$5,$6)`,[req.params.id,file.buffer,file.mimetype,file.originalname,file.size,nextOrder.rows[0].next+offset]);const mediaResult=await c.query(`SELECT id,sort_order FROM post_media WHERE post_id=$1 ORDER BY sort_order`,[req.params.id]);await c.query('COMMIT');res.json({post:{...r.rows[0],media:mediaResult.rows.map((item)=>({...item,url:mediaUrl(req.params.id,item.id)}))}});}catch(e){await c.query('ROLLBACK');next(e)}finally{c.release()}}
export async function deletePost(req,res,next){const c=await pool.connect();try{await c.query('BEGIN');const r=await c.query(`UPDATE posts SET deleted_at=NOW(),updated_at=NOW() WHERE id=$1 AND author_id=$2 AND deleted_at IS NULL RETURNING id`,[req.params.id,req.user.sub]);if(!r.rowCount){await c.query('ROLLBACK');return res.status(404).json({message:'Post not found or you cannot delete it'});}await c.query(`DELETE FROM post_media WHERE post_id=$1`,[req.params.id]);await c.query('COMMIT');res.status(204).end();}catch(e){await c.query('ROLLBACK');next(e)}finally{c.release()}}
export async function reactPost(req,res,next){try{const d=await pool.query(`DELETE FROM post_reactions WHERE post_id=$1 AND user_id=$2 RETURNING post_id`,[req.params.id,req.user.sub]);if(!d.rowCount)await pool.query(`INSERT INTO post_reactions(post_id,user_id) VALUES($1,$2)`,[req.params.id,req.user.sub]);res.json({reacted:!d.rowCount});}catch(e){next(e)}}
export async function commentPost(req,res,next){try{const content=text(req.body.content),parentId=req.body.parentCommentId||null;if(!content)return res.status(400).json({message:'Comment content is required'});if(parentId&&!uuidPattern.test(parentId))return res.status(400).json({message:'Invalid parent comment'});const r=await pool.query(`INSERT INTO post_comments(post_id,author_id,content,parent_comment_id) SELECT $1,$2,$3,$4::uuid WHERE EXISTS(SELECT 1 FROM posts WHERE id=$1 AND deleted_at IS NULL) AND ($4::uuid IS NULL OR EXISTS(SELECT 1 FROM post_comments WHERE id=$4::uuid AND post_id=$1 AND deleted_at IS NULL)) RETURNING *`,[req.params.id,req.user.sub,content,parentId]);if(!r.rowCount)return res.status(404).json({message:parentId?'Post or parent comment not found':'Post not found'});res.status(201).json({comment:r.rows[0]});}catch(e){next(e)}}
export async function updateComment(req,res,next){try{const content=text(req.body.content);if(!content)return res.status(400).json({message:'Comment content is required'});const r=await pool.query(`UPDATE post_comments SET content=$3,updated_at=NOW() WHERE id=$1 AND author_id=$2 AND deleted_at IS NULL RETURNING *`,[req.params.id,req.user.sub,content]);if(!r.rowCount)return res.status(404).json({message:'Comment not found or you cannot edit it'});res.json({comment:r.rows[0]});}catch(e){next(e)}}
export async function deleteComment(req,res,next){try{const r=await pool.query(`UPDATE post_comments SET deleted_at=NOW(),updated_at=NOW() WHERE id=$1 AND author_id=$2 AND deleted_at IS NULL RETURNING id`,[req.params.id,req.user.sub]);if(!r.rowCount)return res.status(404).json({message:'Comment not found or you cannot delete it'});res.status(204).end();}catch(e){next(e)}}

export async function listNetwork(req,res,next){try{const [people,connections]=await Promise.all([pool.query(`SELECT u.id,u.first_name,u.last_name,u.headline,u.city,u.province,u.primary_role,CASE WHEN upm.user_id IS NOT NULL THEN '/api/users/'||u.id||'/avatar' END avatar_url,c.status connection_status,CASE WHEN c.requester_id=$1 THEN 'outgoing' WHEN c.addressee_id=$1 THEN 'incoming' END connection_direction FROM users u LEFT JOIN connections c ON ((c.requester_id=$1 AND c.addressee_id=u.id) OR (c.addressee_id=$1 AND c.requester_id=u.id)) AND c.status IN ('pending','accepted') LEFT JOIN user_profile_media upm ON upm.user_id=u.id WHERE u.id<>$1 AND u.deleted_at IS NULL AND u.status='active' ORDER BY u.first_name,u.last_name`,[req.user.sub]),pool.query(`SELECT c.*,r.first_name requester_first,r.last_name requester_last,a.first_name addressee_first,a.last_name addressee_last FROM connections c JOIN users r ON r.id=c.requester_id JOIN users a ON a.id=c.addressee_id WHERE (c.requester_id=$1 OR c.addressee_id=$1) AND c.status IN ('pending','accepted') ORDER BY c.created_at DESC`,[req.user.sub])]);res.json({people:people.rows,connections:connections.rows});}catch(e){next(e)}}
export async function connectUser(req,res,next){const c=await pool.connect();try{if(req.user.sub===req.params.id)return res.status(400).json({message:'You cannot connect with yourself'});await c.query('BEGIN');const existing=await c.query(`SELECT 1 FROM connections WHERE ((requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1)) AND status IN ('pending','accepted','blocked')`,[req.user.sub,req.params.id]);if(existing.rowCount){await c.query('ROLLBACK');return res.status(409).json({message:'A connection or request already exists'});}await c.query(`DELETE FROM connections WHERE ((requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1)) AND status='declined'`,[req.user.sub,req.params.id]);const r=await c.query(`INSERT INTO connections(requester_id,addressee_id) VALUES($1,$2) RETURNING *`,[req.user.sub,req.params.id]);await c.query('COMMIT');res.status(201).json({connection:r.rows[0]});}catch(e){await c.query('ROLLBACK');next(e)}finally{c.release()}}
export async function cancelConnection(req,res,next){try{const r=await pool.query(`DELETE FROM connections WHERE requester_id=$1 AND addressee_id=$2 AND status='pending' RETURNING requester_id`,[req.user.sub,req.params.addresseeId]);if(!r.rowCount)return res.status(404).json({message:'Pending outgoing request not found'});res.status(204).end();}catch(e){next(e)}}
export async function respondConnection(req,res,next){try{const status=req.body.status;if(!['accepted','declined'].includes(status))return res.status(400).json({message:'Invalid response'});if(status==='declined'){const d=await pool.query(`DELETE FROM connections WHERE requester_id=$1 AND addressee_id=$2 AND status='pending' RETURNING requester_id`,[req.params.requesterId,req.user.sub]);if(!d.rowCount)return res.status(404).json({message:'Connection request not found'});return res.status(204).end();}const r=await pool.query(`UPDATE connections SET status='accepted',responded_at=NOW() WHERE requester_id=$1 AND addressee_id=$2 AND status='pending' RETURNING *`,[req.params.requesterId,req.user.sub]);if(!r.rowCount)return res.status(404).json({message:'Connection request not found'});res.json({connection:r.rows[0]});}catch(e){next(e)}}

export async function listConversations(req,res,next){try{const r=await pool.query(`SELECT c.id,c.updated_at,COALESCE(json_agg(json_build_object('id',u.id,'firstName',u.first_name,'lastName',u.last_name)) FILTER(WHERE u.id<>$1),'[]') members,(SELECT body FROM messages WHERE conversation_id=c.id AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1) last_message FROM conversations c JOIN conversation_members mine ON mine.conversation_id=c.id AND mine.user_id=$1 JOIN conversation_members cm ON cm.conversation_id=c.id JOIN users u ON u.id=cm.user_id GROUP BY c.id ORDER BY c.updated_at DESC`,[req.user.sub]);res.json({conversations:r.rows});}catch(e){next(e)}}
export async function getMessages(req,res,next){try{const member=await pool.query(`SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2`,[req.params.id,req.user.sub]);if(!member.rowCount)return res.status(403).json({message:'Not a conversation member'});const r=await pool.query(`SELECT m.*,u.first_name,u.last_name FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.conversation_id=$1 AND m.deleted_at IS NULL ORDER BY m.created_at`,[req.params.id]);await pool.query(`UPDATE conversation_members SET last_read_at=NOW() WHERE conversation_id=$1 AND user_id=$2`,[req.params.id,req.user.sub]);res.json({messages:r.rows});}catch(e){next(e)}}
export async function startConversation(req,res,next){const c=await pool.connect();try{const otherUser=req.body.userId;if(!otherUser||otherUser===req.user.sub)return res.status(400).json({message:'Choose another user to message'});const existing=await c.query(`SELECT cm.conversation_id id FROM conversation_members cm WHERE cm.user_id=$1 AND EXISTS(SELECT 1 FROM conversation_members x WHERE x.conversation_id=cm.conversation_id AND x.user_id=$2) AND (SELECT COUNT(*) FROM conversation_members n WHERE n.conversation_id=cm.conversation_id)=2 LIMIT 1`,[req.user.sub,otherUser]);if(existing.rowCount)return res.json({conversation:existing.rows[0],existing:true});const target=await c.query(`SELECT 1 FROM users WHERE id=$1 AND status='active' AND deleted_at IS NULL`,[otherUser]);if(!target.rowCount)return res.status(404).json({message:'User not found'});await c.query('BEGIN');const r=await c.query(`INSERT INTO conversations DEFAULT VALUES RETURNING *`);await c.query(`INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2),($1,$3)`,[r.rows[0].id,req.user.sub,otherUser]);const message=text(req.body.message);if(message)await c.query(`INSERT INTO messages(conversation_id,sender_id,body) VALUES($1,$2,$3)`,[r.rows[0].id,req.user.sub,message]);await c.query('COMMIT');res.status(201).json({conversation:r.rows[0],existing:false});}catch(e){await c.query('ROLLBACK');next(e)}finally{c.release()}}
export async function sendMessage(req,res,next){try{const body=text(req.body.body);if(!body)return res.status(400).json({message:'Message cannot be empty'});const member=await pool.query(`SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2`,[req.params.id,req.user.sub]);if(!member.rowCount)return res.status(403).json({message:'Not a conversation member'});const r=await pool.query(`INSERT INTO messages(conversation_id,sender_id,body) VALUES($1,$2,$3) RETURNING *`,[req.params.id,req.user.sub,body]);await pool.query(`UPDATE conversations SET updated_at=NOW() WHERE id=$1`,[req.params.id]);res.status(201).json({message:r.rows[0]});}catch(e){next(e)}}

export async function listNotifications(req,res,next){try{const r=await pool.query(`SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`,[req.user.sub]);res.json({notifications:r.rows});}catch(e){next(e)}}
export async function readNotification(req,res,next){try{await pool.query(`UPDATE notifications SET read_at=NOW() WHERE id=$1 AND user_id=$2`,[req.params.id,req.user.sub]);res.status(204).end();}catch(e){next(e)}}
export async function listReviews(req,res,next){try{const r=await pool.query(`SELECT rv.*,u.first_name,u.last_name,o.name organization_name FROM reviews rv JOIN users u ON u.id=rv.reviewer_user_id LEFT JOIN organizations o ON o.id=rv.reviewee_organization_id WHERE rv.status='published' ORDER BY rv.created_at DESC`);res.json({reviews:r.rows});}catch(e){next(e)}}
export async function createReview(req,res,next){try{const b=req.body;const rel=await pool.query(`SELECT * FROM work_relationships WHERE id=$1 AND (psw_user_id=$2 OR EXISTS(SELECT 1 FROM organization_members WHERE organization_id=work_relationships.organization_id AND user_id=$2))`,[b.relationshipId,req.user.sub]);if(!rel.rowCount)return res.status(403).json({message:'Verified work relationship required'});const r=await pool.query(`INSERT INTO reviews(work_relationship_id,reviewer_user_id,reviewee_user_id,reviewee_organization_id,rating,title,content,status) VALUES($1,$2,$3,$4,$5,$6,$7,'pending') RETURNING *`,[b.relationshipId,req.user.sub,b.revieweeUserId||null,b.revieweeOrganizationId||null,Number(b.rating),text(b.title,180)||null,text(b.content)]);res.status(201).json({review:r.rows[0]});}catch(e){next(e)}}

export async function listReviewRequests(req,res,next){try{
  const r=await pool.query(`SELECT rr.*,r.first_name requester_first,r.last_name requester_last,a.first_name addressee_first,a.last_name addressee_last
    FROM review_requests rr JOIN users r ON r.id=rr.requester_id JOIN users a ON a.id=rr.addressee_id
    WHERE rr.requester_id=$1 OR rr.addressee_id=$1 ORDER BY rr.created_at DESC`,[req.user.sub]);
  res.json({requests:r.rows});
}catch(e){next(e)}}

export async function requestReview(req,res,next){const client=await pool.connect();try{
  const addresseeId=req.body.addresseeId;
  if(!uuidPattern.test(addresseeId))return res.status(400).json({message:'Choose a valid connection'});
  const connected=await client.query(`SELECT 1 FROM connections WHERE status='accepted' AND ((requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1))`,[req.user.sub,addresseeId]);
  if(!connected.rowCount)return res.status(403).json({message:'You can only request reviews from your connections'});
  await client.query('BEGIN');
  const r=await client.query(`INSERT INTO review_requests(requester_id,addressee_id,message) VALUES($1,$2,$3) RETURNING *`,[req.user.sub,addresseeId,text(req.body.message,500)||null]);
  await client.query(`INSERT INTO notifications(user_id,type,title,body,entity_type,entity_id) VALUES($1,'review','Review requested',$2,'review_request',$3)`,[addresseeId,'A connection asked you to share a professional review.',r.rows[0].id]);
  await client.query('COMMIT');
  res.status(201).json({request:r.rows[0]});
}catch(e){await client.query('ROLLBACK');if(e.code==='23505')return res.status(409).json({message:'A review request is already pending'});next(e)}finally{client.release()}}

export async function respondReviewRequest(req,res,next){try{
  if(!uuidPattern.test(req.params.id))return res.status(400).json({message:'Invalid review request'});
  const status=req.body.status;
  if(!['completed','declined'].includes(status))return res.status(400).json({message:'Response must be completed or declined'});
  const rating=Number(req.body.rating),content=text(req.body.content),title=text(req.body.title,180)||null;
  if(status==='completed'&&(!Number.isInteger(rating)||rating<1||rating>5||!content))return res.status(400).json({message:'A rating and written review are required'});
  const r=await pool.query(`UPDATE review_requests SET status=$3,rating=$4,title=$5,content=$6,completed_at=NOW()
    WHERE id=$1 AND addressee_id=$2 AND status='pending' RETURNING *`,
    [req.params.id,req.user.sub,status,status==='completed'?rating:null,status==='completed'?title:null,status==='completed'?content:null]);
  if(!r.rowCount)return res.status(404).json({message:'Pending review request not found'});
  res.json({request:r.rows[0]});
}catch(e){next(e)}}
