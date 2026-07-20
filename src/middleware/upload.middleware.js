import multer from 'multer';

const acceptedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
  fileFilter: (req, file, callback) => {
    if (!acceptedTypes.has(file.mimetype)) {
      const error = new Error('Only JPG, PNG, WebP, and GIF images are allowed');
      error.status = 400;
      return callback(error);
    }
    callback(null, true);
  },
});

export const uploadPostImages = imageUpload.array('images', 5);
export const uploadProfileImage = imageUpload.single('image');
